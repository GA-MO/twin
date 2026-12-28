import type { Body, Mood, Turning } from "../../lib/looks.ts";
import { CELL, COLUMNS, eyeMove, FALLEN, pictureAt, SPAN } from "../../lib/turn.ts";

const MARGIN = (SPAN - 64) / 2;
const INK = "#0b0d14";
const LID = "#14171f";
const FADED: Partial<Record<Mood, { grey: number; dark: number }>> = { done: { grey: 0.65, dark: 0.14 }, quiet: { grey: 0.3, dark: 0.38 } };

export type TurningBody = Body & { turn: Turning };
export type Pose = { degrees: number; eyeX: number; eyeY: number; open: number; lean: number };
export type Drawing = { pen: CanvasRenderingContext2D; sheet: ImageBitmap; body: TurningBody; mood: Mood; isLow: boolean; isPoked: boolean; drawn: string };

function drawEyes({ pen, body, mood, isPoked }: Drawing, { degrees, eyeX, eyeY, open }: Pose, scale: number) {
  const { at, w, h, lid, turn } = body;
  pen.fillStyle = INK;
  pen.strokeStyle = LID;
  pen.lineCap = "round";
  for (const [i, side] of ([-1, 1] as const).entries()) {
    const [x, y] = at[i === 0 ? 0 : 1];
    const move = eyeMove(turn.shape, side, degrees);
    const [fallX, fallY] = turn.shape.fall[i === 0 ? 0 : 1];
    pen.save();
    if (mood === "stuck") {
      const arm = w * 1.05;
      pen.translate((fallX + MARGIN) * scale, (fallY + MARGIN) * scale);
      pen.scale(scale, scale);
      pen.rotate(turn.shape.roll);
      pen.lineWidth = 2.5;
      pen.beginPath();
      pen.moveTo(-arm, -arm);
      pen.lineTo(arm, arm);
      pen.moveTo(arm, -arm);
      pen.lineTo(-arm, arm);
      pen.stroke();
      pen.restore();
      continue;
    }
    pen.translate((x + move.x + eyeX + MARGIN) * scale, (y + move.y + eyeY + MARGIN) * scale);
    pen.scale(scale * move.narrow, scale);
    pen.beginPath();
    if (mood === "done" && !isPoked) {
      pen.lineWidth = 2.6;
      pen.moveTo(-lid, 1);
      pen.quadraticCurveTo(0, lid + 1.5, lid, 1);
      pen.stroke();
    } else if (mood === "quiet") {
      pen.roundRect(-w * 1.1, -1, w * 2.2, h * 0.97, w * 0.94);
      pen.fill();
    } else {
      pen.scale(1, open);
      pen.roundRect(-w, -h, w * 2, h * 2, w);
      pen.fill();
      pen.fillStyle = "#fff";
      pen.beginPath();
      pen.arc(-w * 0.22, -h * 0.55, w * 0.4, 0, 7);
      pen.fill();
      pen.fillStyle = INK;
    }
    pen.restore();
  }
}

function fade(pen: CanvasRenderingContext2D, { grey, dark }: { grey: number; dark: number }, size: number, drawPicture: () => void) {
  pen.fillStyle = "#808080";
  pen.globalAlpha = grey;
  pen.globalCompositeOperation = "saturation";
  pen.fillRect(0, 0, size, size);
  pen.globalAlpha = 1;
  pen.globalCompositeOperation = "destination-in";
  drawPicture();
  pen.fillStyle = "#000";
  pen.globalAlpha = dark;
  pen.globalCompositeOperation = "source-atop";
  pen.fillRect(0, 0, size, size);
  pen.globalAlpha = 1;
  pen.globalCompositeOperation = "source-over";
}

export function draw(t: Drawing, pose: Pose) {
  const { pen, sheet, body, mood, isLow } = t;
  const size = pen.canvas.width;
  const scale = size / SPAN;
  const drawn = [Math.round(pose.degrees * 4), Math.round(pose.eyeX * scale * 2), Math.round(pose.eyeY * scale * 2), Math.round(pose.open * 12), t.isPoked, size].join();
  if (!size || drawn === t.drawn) return;
  t.drawn = drawn;
  const picture = mood === "stuck" ? FALLEN : pictureAt(pose.degrees);
  const [middle, foot] = [(SPAN / 2) * scale, (body.turn.shape.floor + MARGIN) * scale];
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.clearRect(0, 0, size, size);
  pen.translate(middle, foot);
  pen.rotate(pose.lean);
  pen.translate(-middle, -foot);
  pen.imageSmoothingQuality = "medium";
  const drawPicture = () => pen.drawImage(sheet, (picture % COLUMNS) * CELL, Math.floor(picture / COLUMNS) * CELL, CELL, CELL, 0, 0, size, size);
  drawPicture();
  const faded = isLow ? undefined : FADED[mood];
  if (faded) fade(pen, faded, size, drawPicture);
  drawEyes(t, pose, scale);
}
