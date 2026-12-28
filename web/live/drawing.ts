import type { Body, Mood, Turning } from "../../lib/looks.ts";
import { CELL, COLUMNS, eyeMove, FALLEN, pictureAt, SPAN } from "../../lib/turn.ts";

const MARGIN = (SPAN - 64) / 2;
const INK = "#0b0d14";
const LID = "#14171f";
const WHITE = "#fff";
const LIT = "#6cecff";
const HALO = "#1fd9ff";
const HALO_BLUR = 4;
const FADED: Partial<Record<Mood, { grey: number; dark: number }>> = { done: { grey: 0.8, dark: 0.2 }, quiet: { grey: 0.3, dark: 0.38 } };

export type TurningBody = Body & { turn: Turning };
export type Pose = { degrees: number; eyeX: number; eyeY: number; pupilX: number; pupilY: number; open: number; lean: number };
export type Tones = { asleep: string; quiet: string };
type Paint = { fill: string; line: string; halo: string | null };
export type Drawing = { pen: CanvasRenderingContext2D; sheet: ImageBitmap; body: TurningBody; tones: Tones; mood: Mood; isLow: boolean; isPoked: boolean; drawn: string };

const isWide = (body: Body) => body.eyes === "big";

function paintOf({ eyes, colors }: Body, mood: Mood, { asleep, quiet }: Tones): Paint {
  if (eyes === "dark" || eyes === "big") return { fill: INK, line: LID, halo: null };
  if (mood === "done") return { fill: asleep, line: asleep, halo: null };
  const lit = eyes === "glow" ? (colors?.lit ?? LIT) : WHITE;
  if (mood === "quiet") return { fill: eyes === "glow" ? lit : quiet, line: lit, halo: null };
  return { fill: lit, line: lit, halo: eyes === "glow" ? (colors?.halo ?? HALO) : null };
}

function drawCross(pen: CanvasRenderingContext2D, arm: number) {
  pen.lineWidth = 2.5;
  pen.moveTo(-arm, -arm);
  pen.lineTo(arm, arm);
  pen.moveTo(arm, -arm);
  pen.lineTo(-arm, arm);
  pen.stroke();
}

function drawAsleep(pen: CanvasRenderingContext2D, lid: number) {
  pen.lineWidth = 2.6;
  pen.moveTo(-lid, 1);
  pen.quadraticCurveTo(0, lid + 1.5, lid, 1);
  pen.stroke();
}

function drawHalfOpen(pen: CanvasRenderingContext2D, w: number, h: number) {
  pen.roundRect(-w * 1.1, -1, w * 2.2, h * 0.97, { x: w * 0.94, y: Math.min(w * 0.94, h * 0.485) });
  pen.fill();
}

function drawRound(pen: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  pen.fillStyle = color;
  pen.beginPath();
  pen.ellipse(x, y, w, h, 0, 0, 7);
  pen.fill();
}

function drawWide(pen: CanvasRenderingContext2D, w: number, h: number, { pupilX, pupilY }: Pose) {
  drawRound(pen, 0, 0, w, h, "#4a3f55");
  drawRound(pen, 0, h * 0.04, w * 0.9, h * 0.9, "#3fa9ff");
  drawRound(pen, 0, h * 0.3, w * 0.72, h * 0.6, "#a6e4ff");
  pen.translate(pupilX, pupilY);
  drawRound(pen, 0, 0, w * 0.66, h * 0.72, INK);
  drawRound(pen, -w * 0.26, -h * 0.34, w * 0.27, w * 0.27, WHITE);
  drawRound(pen, w * 0.28, h * 0.32, w * 0.13, w * 0.13, WHITE);
}

function drawOpen(pen: CanvasRenderingContext2D, w: number, h: number, isShiny: boolean) {
  pen.roundRect(-w, -h, w * 2, h * 2, w);
  pen.fill();
  if (isShiny) drawRound(pen, -w * 0.22, -h * 0.55, w * 0.4, w * 0.4, WHITE);
}

function drawEye({ pen, body, mood, isPoked }: Drawing, pose: Pose) {
  const { w, h, lid, eyes } = body;
  const half = isWide(body) ? 0.5 : 1;
  pen.beginPath();
  if (mood === "stuck") return drawCross(pen, w * (isWide(body) ? 0.72 : 1.05));
  if (mood === "done" && !isPoked) return drawAsleep(pen, lid);
  if (mood === "quiet") return drawHalfOpen(pen, w * half, h * half);
  pen.scale(1, pose.open);
  if (isWide(body)) drawWide(pen, w, h, pose);
  else drawOpen(pen, w, h, eyes === "dark");
}

function drawEyes(t: Drawing, pose: Pose, scale: number) {
  const { pen, body, mood, tones, isPoked } = t;
  const { at, turn } = body;
  const paint = paintOf(body, isPoked ? "look" : mood, tones);
  pen.lineCap = "round";
  for (const [i, side] of ([-1, 1] as const).entries()) {
    const n = i === 0 ? 0 : 1;
    pen.save();
    pen.fillStyle = paint.fill;
    pen.strokeStyle = paint.line;
    if (paint.halo) {
      pen.shadowColor = paint.halo;
      pen.shadowBlur = HALO_BLUR * scale;
    }
    if (mood === "stuck") {
      const [x, y] = turn.shape.fall[n];
      pen.translate((x + MARGIN) * scale, (y + MARGIN) * scale);
      pen.scale(scale, scale);
      pen.rotate(turn.shape.roll);
    } else {
      const [x, y] = at[n];
      const move = eyeMove(turn.shape, side, pose.degrees);
      pen.translate((x + move.x + pose.eyeX + MARGIN) * scale, (y + move.y + pose.eyeY + MARGIN) * scale);
      pen.scale(scale * move.narrow, scale);
    }
    drawEye(t, pose);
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
  const drawn = [Math.round(pose.degrees * 4), Math.round(pose.eyeX * scale * 2), Math.round(pose.eyeY * scale * 2), Math.round(pose.pupilX * scale * 2), Math.round(pose.pupilY * scale * 2), Math.round(pose.open * 12), t.isPoked, size].join();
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
  const faded = isLow || (body.isFirst && mood === "done") ? undefined : FADED[mood];
  if (faded) fade(pen, faded, size, drawPicture);
  drawEyes(t, pose, scale);
}
