import type { SocialPlatform } from "@prisma/client";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_FORMAT,
  effectiveFormat,
  groupByMedia,
  isVideoOnly,
  mediaGroupKey,
  type PlatformFormat,
} from "@/lib/social/media-format";

const IMAGE_MINIMAL: PlatformFormat = {
  mediaFormat: "IMAGE",
  overlayTemplate: "MINIMAL",
};
const IMAGE_DETAIL: PlatformFormat = {
  mediaFormat: "IMAGE",
  overlayTemplate: "DETAIL_PROPERTI",
};

describe("effectiveFormat", () => {
  it("falls back to video when the agent has never chosen", () => {
    // The legacy default. An account created before this feature has no row,
    // and must keep posting video after deployment.
    expect(effectiveFormat("THREADS", undefined)).toEqual(DEFAULT_FORMAT);
    expect(DEFAULT_FORMAT.mediaFormat).toBe("VIDEO");
  });

  it("forces YouTube to video even when a row says otherwise", () => {
    // Not merely disabled in the form: a row written before the lock, or
    // edited straight in the database, must not reach delivery as an image
    // post YouTube cannot accept.
    expect(effectiveFormat("YOUTUBE", IMAGE_DETAIL)).toEqual({
      mediaFormat: "VIDEO",
      overlayTemplate: "NONE",
    });
    expect(isVideoOnly("YOUTUBE")).toBe(true);
    expect(isVideoOnly("THREADS")).toBe(false);
  });

  it("keeps the chosen template for image platforms", () => {
    expect(effectiveFormat("INSTAGRAM", IMAGE_DETAIL)).toEqual(IMAGE_DETAIL);
  });

  it("clears a template left over from a switch back to video", () => {
    // Otherwise two video platforms carrying different stale templates
    // would key into two groups and issue two identical video posts.
    const stale: PlatformFormat = {
      mediaFormat: "VIDEO",
      overlayTemplate: "DETAIL_PROPERTI",
    };
    expect(effectiveFormat("TIKTOK", stale).overlayTemplate).toBe("NONE");
    expect(mediaGroupKey(effectiveFormat("TIKTOK", stale))).toBe("VIDEO");
  });
});

describe("groupByMedia", () => {
  const platformOf = (p: SocialPlatform) => p;

  function group(
    platforms: SocialPlatform[],
    stored: Partial<Record<SocialPlatform, PlatformFormat>>,
  ) {
    return groupByMedia(platforms, platformOf, (p) => stored[p]);
  }

  it("keeps every video channel in ONE group, so the reel renders once", () => {
    const groups = group(["THREADS", "TIKTOK", "YOUTUBE"], {});
    expect(groups).toHaveLength(1);
    expect(groups[0]!.key).toBe("VIDEO");
    expect(groups[0]!.members).toEqual(["THREADS", "TIKTOK", "YOUTUBE"]);
  });

  it("splits platforms that want different overlay templates", () => {
    // Different templates mean different image URLs, which Zernio cannot
    // express in one post.
    const groups = group(["THREADS", "INSTAGRAM"], {
      THREADS: IMAGE_MINIMAL,
      INSTAGRAM: IMAGE_DETAIL,
    });
    expect(groups.map((g) => g.key)).toEqual([
      "IMAGE:DETAIL_PROPERTI",
      "IMAGE:MINIMAL",
    ]);
  });

  it("shares one group between platforms wanting the SAME template", () => {
    const groups = group(["THREADS", "INSTAGRAM"], {
      THREADS: IMAGE_MINIMAL,
      INSTAGRAM: IMAGE_MINIMAL,
    });
    expect(groups).toHaveLength(1);
    expect(groups[0]!.members).toEqual(["THREADS", "INSTAGRAM"]);
  });

  it("mixes video and image in one job, video group first", () => {
    // The headline case from the issue: video to YouTube, images elsewhere.
    const groups = group(["YOUTUBE", "THREADS", "INSTAGRAM"], {
      THREADS: IMAGE_MINIMAL,
      INSTAGRAM: IMAGE_MINIMAL,
    });
    expect(groups.map((g) => g.key)).toEqual(["VIDEO", "IMAGE:MINIMAL"]);
    expect(groups[0]!.members).toEqual(["YOUTUBE"]);
    expect(groups[1]!.members).toEqual(["THREADS", "INSTAGRAM"]);
  });

  it("orders groups deterministically regardless of channel order", () => {
    const a = group(["INSTAGRAM", "THREADS", "TIKTOK"], {
      INSTAGRAM: IMAGE_DETAIL,
      THREADS: IMAGE_MINIMAL,
    });
    const b = group(["TIKTOK", "THREADS", "INSTAGRAM"], {
      INSTAGRAM: IMAGE_DETAIL,
      THREADS: IMAGE_MINIMAL,
    });
    expect(a.map((g) => g.key)).toEqual(b.map((g) => g.key));
    expect(a.map((g) => g.key)).toEqual([
      "VIDEO",
      "IMAGE:DETAIL_PROPERTI",
      "IMAGE:MINIMAL",
    ]);
  });

  it("returns nothing for no channels", () => {
    expect(group([], {})).toEqual([]);
  });
});
