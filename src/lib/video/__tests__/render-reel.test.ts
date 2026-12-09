import { describe, expect, it } from "vitest";

import {
  buildConcatCommand,
  buildNormalizeBgmCommand,
  buildOverlayAndAudioCommand,
  buildSegmentCommand,
} from "@/lib/video/render-reel";

describe("buildSegmentCommand", () => {
  it("loops a still image for the segment duration", () => {
    const cmd = buildSegmentCommand(
      { type: "image", path: "/tmp/a.jpg", duration: 3 },
      "/tmp/seg0.mp4",
    );
    expect(cmd).toContain("-loop");
    expect(cmd.join(" ")).toContain("-t 3");
    expect(cmd).toContain("-an");
    expect(cmd).toContain("/tmp/seg0.mp4");
  });

  it("scales and crops to 720x1280", () => {
    const cmd = buildSegmentCommand(
      { type: "image", path: "/tmp/a.jpg", duration: 3 },
      "/tmp/seg0.mp4",
    );
    const vf = cmd[cmd.indexOf("-vf") + 1]!;
    expect(vf).toContain("scale=720:1280:force_original_aspect_ratio=increase");
    expect(vf).toContain("crop=720:1280");
  });

  it("places -ss AFTER -i for clips (output-side seek)", () => {
    // Input-side seek keeps the source timestamps, which corrupts the concat
    // timeline and makes the overlay vanish after the first segment.
    const cmd = buildSegmentCommand(
      { type: "video", path: "/tmp/v.mp4", duration: 6, startAt: 4 },
      "/tmp/seg1.mp4",
    );
    expect(cmd.indexOf("-ss")).toBeGreaterThan(cmd.indexOf("-i"));
    expect(cmd[cmd.indexOf("-ss") + 1]).toBe("4");
  });

  it("pins every segment to a single thread", () => {
    const cmd = buildSegmentCommand(
      { type: "image", path: "/tmp/a.jpg", duration: 3 },
      "/tmp/seg0.mp4",
    );
    expect(cmd[cmd.indexOf("-threads") + 1]).toBe("1");
  });
});

describe("buildConcatCommand", () => {
  it("stream-copies rather than re-encoding", () => {
    const cmd = buildConcatCommand("/tmp/list.txt", "/tmp/silent.mp4");
    expect(cmd).toContain("concat");
    expect(cmd[cmd.indexOf("-c") + 1]).toBe("copy");
  });
});

describe("buildOverlayAndAudioCommand", () => {
  const cmd = buildOverlayAndAudioCommand(
    "/tmp/silent.mp4",
    "/tmp/overlay.png",
    "/tmp/bgm.mp3",
    60,
    "/tmp/out.mp4",
  );

  it("loops the overlay PNG so it persists for the whole reel", () => {
    // Without -loop 1 the overlay only covers the first segment.
    const overlayIndex = cmd.indexOf("/tmp/overlay.png");
    expect(cmd.slice(0, overlayIndex)).toContain("-loop");
    expect(cmd.slice(0, overlayIndex)).toContain("-framerate");
  });

  it("loops the background music indefinitely", () => {
    expect(cmd[cmd.indexOf("-stream_loop") + 1]).toBe("-1");
  });

  it("maps the overlaid video and the trimmed audio branch", () => {
    const filtergraph = cmd[cmd.indexOf("-filter_complex") + 1]!;
    expect(filtergraph).toContain("[0:v][1:v]overlay=0:0[outv]");
    const mapIndices = cmd
      .map((arg, i) => (arg === "-map" ? i : -1))
      .filter((i) => i !== -1);
    expect(mapIndices.map((i) => cmd[i + 1])).toEqual(["[outv]", "[outa]"]);
  });

  it("bounds the audio branch inside the filtergraph instead of using -shortest", () => {
    // -shortest finalises the muxer the instant the VIDEO output hits -t,
    // discarding whatever audio the encoder had queued but not yet muxed —
    // this is the defect that silenced the last ~8s of every reel. An
    // `atrim` on the audio branch itself makes -shortest unnecessary: both
    // mapped streams already end at `duration`.
    const filtergraph = cmd[cmd.indexOf("-filter_complex") + 1]!;
    expect(filtergraph).toContain("[2:a]atrim=0:60");
    expect(filtergraph).toContain("[outa]");
    expect(cmd).not.toContain("-shortest");
  });

  it("encodes audio and caps the output at the target duration", () => {
    expect(cmd[cmd.indexOf("-c:a") + 1]).toBe("aac");
    expect(cmd[cmd.indexOf("-t") + 1]).toBe("60");
  });

  it("enables faststart for social platforms", () => {
    expect(cmd[cmd.indexOf("-movflags") + 1]).toBe("+faststart");
  });
});

describe("buildNormalizeBgmCommand", () => {
  const cmd = buildNormalizeBgmCommand("/tmp/bgm.mp3", 60, "/tmp/bgm-out.mp3");

  it("loops the source so a shorter-than-target track still fills the duration", () => {
    expect(cmd[cmd.indexOf("-stream_loop") + 1]).toBe("-1");
  });

  it("trims to exactly the target duration", () => {
    expect(cmd[cmd.indexOf("-t") + 1]).toBe("60");
  });

  it("encodes to mp3 rather than passing through the source codec", () => {
    expect(cmd[cmd.indexOf("-c:a") + 1]).toBe("libmp3lame");
  });
});
