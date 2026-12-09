import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import ffmpegPath from "ffmpeg-static";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import type { Session } from "next-auth";
import {
  describe,
  it,
  expect,
  afterAll,
  afterEach,
  beforeAll,
  vi,
  type MockedFunction,
} from "vitest";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { createAudio, toggleAudio, deleteAudio } from "@/actions/audio";
import { auth } from "@/lib/auth";
import { cloudinary } from "@/lib/cloudinary";
import { db } from "@/lib/db";

import { createTracker } from "@/lib/__tests__/helpers/db-fixtures";

// The three actions here are admin-only and validate-before-persist: a
// candidate file is downloaded and probed with ffprobe BEFORE any Audio row
// is written, so a corrupt/undecodable upload is rejected here rather than
// blowing up a reel render ~90s in. Candidate bytes are served via msw (the
// established pattern — see src/lib/video/__tests__/bgm.integration.test.ts)
// so no real network access is required.
const execFileAsync = promisify(execFile);
const AUDIO_HOST = "https://audio.fixture.test";

// The fileUrl schema pins uploads to wherever we actually serve Cloudinary
// media from (deliveryBaseUrl()), not a hard-coded res.cloudinary.com — this
// keeps local demo mode (which overrides CLOUDINARY_DELIVERY_BASE_URL to
// point at /api/cloudinary-mock) working. Here it's pointed at the msw
// fixture host, exactly the same shape as that demo-mode override.
process.env.CLOUDINARY_DELIVERY_BASE_URL = AUDIO_HOST;

const mockedAuth = auth as unknown as MockedFunction<
  () => Promise<Session | null>
>;

const tracker = createTracker();

let tmpDir: string;
let goodMp3: Buffer;

const server = setupServer(
  http.get(`${AUDIO_HOST}/good.mp3`, () =>
    HttpResponse.arrayBuffer(goodMp3.buffer as ArrayBuffer, {
      headers: { "content-type": "audio/mpeg" },
    }),
  ),
  http.get(`${AUDIO_HOST}/broken.mp3`, () =>
    HttpResponse.text("not actually an mp3", {
      headers: { "content-type": "audio/mpeg" },
    }),
  ),
);

beforeAll(async () => {
  tmpDir = await mkdtemp(path.join(os.tmpdir(), "audio-action-test-"));
  const tonePath = path.join(tmpDir, "tone.mp3");
  await execFileAsync(ffmpegPath!, [
    "-f", "lavfi",
    "-i", "sine=frequency=440:duration=1",
    "-c:a", "libmp3lame",
    "-y", tonePath,
  ]);
  goodMp3 = await readFile(tonePath);
  server.listen({ onUnhandledRequest: "error" });
}, 60_000);

afterAll(async () => {
  server.close();
  await rm(tmpDir, { recursive: true, force: true });
  delete process.env.CLOUDINARY_DELIVERY_BASE_URL;
});

afterEach(async () => {
  vi.clearAllMocks();
  await db.audio.deleteMany({});
  await tracker.cleanup();
});

function actAs(user: { id: string; role: "AGENT" | "ADMIN" }) {
  mockedAuth.mockResolvedValue({
    user: { id: user.id, role: user.role, hasProfile: true },
    expires: "",
  });
}

const validInput = {
  name: "Tone Test",
  category: "Instrumental",
  fileUrl: `${AUDIO_HOST}/good.mp3`,
};

// Real Cloudinary delivery URLs carry a resourceType/upload/version/public_id
// shape (see src/lib/cloudinary.ts's publicIdFromDeliveryUrl); the fixture
// `good.mp3` URL above is flat and does not, so it is unusable for asserting
// the derived public_id passed to the Cloudinary destroy call.
const CLOUDINARY_SHAPED_URL = `${AUDIO_HOST}/video/upload/v1700000000/audio/tracks/abc123.mp3`;

async function createExistingTrack(
  overrides: { isActive?: boolean; fileUrl?: string } = {},
) {
  return db.audio.create({
    data: {
      name: "Existing Track",
      category: "Instrumental",
      fileUrl: `${AUDIO_HOST}/good.mp3`,
      isActive: true,
      ...overrides,
    },
  });
}

describe("createAudio", () => {
  it("denies an AGENT caller and writes no row", async () => {
    const agent = await tracker.createUser("AGENT");
    actAs(agent);

    const result = await createAudio(validInput);

    expect(result.ok).toBe(false);
    expect(await db.audio.count()).toBe(0);
  });

  it("denies an unauthenticated caller and writes no row", async () => {
    mockedAuth.mockResolvedValue(null);

    const result = await createAudio(validInput);

    expect(result.ok).toBe(false);
    expect(await db.audio.count()).toBe(0);
  });

  it("rejects a fileUrl from a host other than the Cloudinary delivery host", async () => {
    const admin = await tracker.createUser("ADMIN");
    actAs(admin);

    const result = await createAudio({
      ...validInput,
      fileUrl: "https://evil.example.com/good.mp3",
    });

    expect(result.ok).toBe(false);
    expect(await db.audio.count()).toBe(0);
  });

  // These two actually exercise downloadToFile + ffprobe (mkdtemp, an msw
  // round trip, and a real ffprobe spawn), unlike the schema/auth-only cases
  // above — under load (e.g. running after the render-heavy files elsewhere
  // in this suite) that can occasionally exceed vitest's 5000ms default.
  it(
    "validates before persisting: an undecodable file creates no Audio row",
    async () => {
      const admin = await tracker.createUser("ADMIN");
      actAs(admin);

      const result = await createAudio({
        ...validInput,
        fileUrl: `${AUDIO_HOST}/broken.mp3`,
      });

      expect(result.ok).toBe(false);
      expect(await db.audio.count()).toBe(0);
      expect(await db.auditLog.count({ where: { actorId: admin.id } })).toBe(0);
    },
    20_000,
  );

  it(
    "writes the row and an AuditLog entry on the happy path",
    async () => {
      const admin = await tracker.createUser("ADMIN");
      actAs(admin);

      const result = await createAudio(validInput);
      expect(result).toEqual({ ok: true });

      const audio = await db.audio.findFirstOrThrow({
        where: { name: "Tone Test" },
      });
      expect(audio.category).toBe("Instrumental");
      expect(audio.fileUrl).toBe(validInput.fileUrl);
      expect(audio.isActive).toBe(true);

      const audits = await db.auditLog.findMany({
        where: { entityType: "Audio", entityId: audio.id },
      });
      expect(audits).toHaveLength(1);
      expect(audits[0].actorId).toBe(admin.id);
      expect(audits[0].action).toBe("audio.create");
    },
    20_000,
  );
});

describe("toggleAudio", () => {
  it("denies an AGENT caller and leaves the row untouched", async () => {
    const agent = await tracker.createUser("AGENT");
    const audio = await createExistingTrack();
    actAs(agent);

    const result = await toggleAudio(audio.id, false);

    expect(result.ok).toBe(false);
    expect(
      (await db.audio.findUniqueOrThrow({ where: { id: audio.id } })).isActive,
    ).toBe(true);
  });

  it("denies an unauthenticated caller and leaves the row untouched", async () => {
    const audio = await createExistingTrack();
    mockedAuth.mockResolvedValue(null);

    const result = await toggleAudio(audio.id, false);

    expect(result.ok).toBe(false);
    expect(
      (await db.audio.findUniqueOrThrow({ where: { id: audio.id } })).isActive,
    ).toBe(true);
  });

  it("deactivates the track and writes an AuditLog entry", async () => {
    const admin = await tracker.createUser("ADMIN");
    const audio = await createExistingTrack();
    actAs(admin);

    expect(await toggleAudio(audio.id, false)).toEqual({ ok: true });
    expect(
      (await db.audio.findUniqueOrThrow({ where: { id: audio.id } })).isActive,
    ).toBe(false);

    const audits = await db.auditLog.findMany({
      where: { entityType: "Audio", entityId: audio.id },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0].actorId).toBe(admin.id);
    expect(audits[0].action).toBe("audio.deactivate");
  });

  it("reactivates the track and writes an AuditLog entry", async () => {
    const admin = await tracker.createUser("ADMIN");
    const audio = await createExistingTrack({ isActive: false });
    actAs(admin);

    expect(await toggleAudio(audio.id, true)).toEqual({ ok: true });
    expect(
      (await db.audio.findUniqueOrThrow({ where: { id: audio.id } })).isActive,
    ).toBe(true);

    const audits = await db.auditLog.findMany({
      where: { entityType: "Audio", entityId: audio.id },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0].action).toBe("audio.activate");
  });
});

describe("deleteAudio", () => {
  it("denies an AGENT caller and leaves the row in place", async () => {
    const agent = await tracker.createUser("AGENT");
    const audio = await createExistingTrack();
    actAs(agent);

    const result = await deleteAudio(audio.id);

    expect(result.ok).toBe(false);
    expect(await db.audio.findUnique({ where: { id: audio.id } })).not.toBeNull();
  });

  it("denies an unauthenticated caller and leaves the row in place", async () => {
    const audio = await createExistingTrack();
    mockedAuth.mockResolvedValue(null);

    const result = await deleteAudio(audio.id);

    expect(result.ok).toBe(false);
    expect(await db.audio.findUnique({ where: { id: audio.id } })).not.toBeNull();
  });

  it("deletes the track and writes an AuditLog entry", async () => {
    const admin = await tracker.createUser("ADMIN");
    const audio = await createExistingTrack();
    actAs(admin);

    expect(await deleteAudio(audio.id)).toEqual({ ok: true });
    expect(await db.audio.findUnique({ where: { id: audio.id } })).toBeNull();

    const audits = await db.auditLog.findMany({
      where: { entityType: "Audio", entityId: audio.id },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0].actorId).toBe(admin.id);
    expect(audits[0].action).toBe("audio.delete");
    expect(audits[0].meta).toEqual({ name: "Existing Track" });
  });

  describe("Cloudinary asset destruction", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("destroys the Cloudinary asset derived from fileUrl, as a video resource", async () => {
      const destroySpy = vi
        .spyOn(cloudinary.uploader, "destroy")
        .mockResolvedValue({ result: "ok" });
      const admin = await tracker.createUser("ADMIN");
      const audio = await createExistingTrack({ fileUrl: CLOUDINARY_SHAPED_URL });
      actAs(admin);

      expect(await deleteAudio(audio.id)).toEqual({ ok: true });

      expect(destroySpy).toHaveBeenCalledWith("audio/tracks/abc123", {
        resource_type: "video",
      });
    });

    it("still deletes the row and writes the AuditLog entry when the destroy throws", async () => {
      vi.spyOn(cloudinary.uploader, "destroy").mockRejectedValue(
        new Error("cloudinary is down"),
      );
      const admin = await tracker.createUser("ADMIN");
      const audio = await createExistingTrack({ fileUrl: CLOUDINARY_SHAPED_URL });
      actAs(admin);

      expect(await deleteAudio(audio.id)).toEqual({ ok: true });
      expect(await db.audio.findUnique({ where: { id: audio.id } })).toBeNull();

      const audits = await db.auditLog.findMany({
        where: { entityType: "Audio", entityId: audio.id },
      });
      expect(audits).toHaveLength(1);
      expect(audits[0].action).toBe("audio.delete");
    });

    it("still deletes the row when the public_id cannot be derived from fileUrl", async () => {
      const destroySpy = vi.spyOn(cloudinary.uploader, "destroy");
      const admin = await tracker.createUser("ADMIN");
      // createExistingTrack's default fileUrl (AUDIO_HOST/good.mp3) has no
      // upload/authenticated segment, so derivation fails before the SDK is
      // ever called.
      const audio = await createExistingTrack();
      actAs(admin);

      expect(await deleteAudio(audio.id)).toEqual({ ok: true });
      expect(await db.audio.findUnique({ where: { id: audio.id } })).toBeNull();
      expect(destroySpy).not.toHaveBeenCalled();
    });
  });
});
