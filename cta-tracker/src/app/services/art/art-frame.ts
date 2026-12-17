/**
 * How the gallery view's frame is sized: a thin black moulding, a white mat and the picture, the
 * same look as the small framed picture hung beside the stop's name.
 *
 * Every part is a share of the picture's long side, so a tall work and a wide one get the same
 * frame at their own proportions, and the picture takes most of the width (about 89% of the frame
 * on a phone). The owner picked these shares from a page of prototypes in December 2026 ("Like the
 * preview" at Thin).
 */

/** The moulding's width, as a share of the picture's long side. */
export const FRAME_MOULD = 0.018;
/** The mat's width, the same way. */
export const FRAME_MAT = 0.042;
/** The thinnest moulding drawn, in pixels, so a small screen still shows a frame. */
const MIN_MOULD_PX = 4;
/** The frame's depth (its sides seen as it turns) never goes under this, in pixels. */
const MIN_DEPTH_PX = 8;

export interface GalleryFrame {
  /** The whole frame, outside edge to outside edge, in pixels. */
  readonly width: number;
  readonly height: number;
  /** The moulding, the mat and the mat's bevel, each one side's width in pixels. */
  readonly mould: number;
  readonly mat: number;
  readonly bevel: number;
  /** How deep the frame is, for its sides. */
  readonly depth: number;
}

/**
 * The largest frame for a work of `width` by `height` that fits in `roomWidth` by `roomHeight`.
 * A work with no size reads as square, and a room under 160 px is treated as 160.
 */
export function galleryFrame(width: number, height: number, roomWidth: number, roomHeight: number): GalleryFrame {
  const aspect = width > 0 && height > 0 ? width / height : 1;
  const room = Math.max(160, roomWidth);
  const maxHeight = Math.max(160, roomHeight);
  // The picture's sides as shares of its long side.
  const pw = aspect >= 1 ? 1 : aspect;
  const ph = aspect >= 1 ? 1 / aspect : 1;
  const edge = FRAME_MAT + FRAME_MOULD;
  const scale = Math.min(room / (pw + 2 * edge), maxHeight / (ph + 2 * edge));
  const mat = Math.round(scale * FRAME_MAT);
  const mould = Math.max(MIN_MOULD_PX, Math.round(scale * FRAME_MOULD));
  const bevel = mat >= 8 ? 3 : 2;
  const around = 2 * (mat + mould + bevel);
  // The picture takes what the rounded borders leave, so the frame never spills past the room.
  const pictureWidth = Math.max(1, Math.floor(Math.min(room - around, (maxHeight - around) * aspect)));
  return {
    width: pictureWidth + around,
    height: Math.max(1, Math.round(pictureWidth / aspect)) + around,
    mould,
    mat,
    bevel,
    depth: Math.max(MIN_DEPTH_PX, Math.round(mould * 0.7))
  };
}

/** The room the frame has in the gallery view: the dialog's width less room to turn, half the screen's height. */
export function galleryRoom(viewportWidth: number, viewportHeight: number): { width: number; height: number } {
  const dialog = Math.min(viewportWidth - 24, 560);
  return { width: dialog - 60, height: viewportHeight * 0.5 };
}
