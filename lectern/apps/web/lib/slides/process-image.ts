import "server-only";
import sharp from "sharp";
import { SLIDE_WEBP_QUALITY, SLIDE_WIDTH_PX, THUMB_WIDTH_PX } from "@lectern/shared";

export type ProcessedSlide = {
  image: Buffer;
  thumb: Buffer;
  width: number;
  height: number;
};

// Turns an uploaded image into the slide WebP and its thumbnail, matching what
// the conversion worker will produce for PDF pages (build plan section 12.3).
export async function processSlideImage(input: Buffer): Promise<ProcessedSlide> {
  // limitInputPixels guards against decompression bombs. Metadata is dropped.
  const source = sharp(input, { limitInputPixels: 60_000_000, failOn: "error" }).rotate();

  const { data: image, info } = await source
    .clone()
    .resize({ width: SLIDE_WIDTH_PX, withoutEnlargement: true })
    .webp({ quality: SLIDE_WEBP_QUALITY })
    .toBuffer({ resolveWithObject: true });

  const thumb = await source
    .clone()
    .resize({ width: THUMB_WIDTH_PX, withoutEnlargement: true })
    .webp({ quality: SLIDE_WEBP_QUALITY })
    .toBuffer();

  return { image, thumb, width: info.width, height: info.height };
}
