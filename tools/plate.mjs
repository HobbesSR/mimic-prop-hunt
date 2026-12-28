// Print the same 16:9 plate for the briefing, field guide and story shelf.
import { execFileSync } from 'node:child_process';
import { mkdirSync, renameSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';

export async function savePlate(page, name, crop) {
  const shot = await page.screenshot();
  const data = await page.evaluate(async ({ png, crop = [1, 0.5] }) => {
    const frame = new Image();
    frame.src = 'data:image/png;base64,' + png;
    await frame.decode();
    const still = document.createElement('canvas');
    still.width = 800;
    still.height = 450;
    const g = still.getContext('2d');
    g.imageSmoothingQuality = 'high';
    const [scale, centre] = crop;
    const w = frame.width * scale, h = frame.height * scale;
    g.drawImage(frame, (frame.width - w) / 2, frame.height * centre - h / 2, w, h, 0, 0, still.width, still.height);
    return still.toDataURL('image/webp', 0.88).split(',')[1];
  }, { png: shot.toString('base64'), crop });
  await writeFile(`web/assets/${name}.webp`, Buffer.from(data, 'base64'));
}

// A cut fits in memory. Publish the film only after the encoder has written
// its duration and seek table. It needs no sound or transport controls.
export function saveClip(name, frames) {
  mkdirSync('.shots', { recursive: true });
  const path = `.shots/${name}-${process.pid}.webm`;
  execFileSync('ffmpeg', [
    '-v', 'error', '-y', '-framerate', '20', '-f', 'image2pipe', '-vcodec', 'png', '-i', 'pipe:0',
    '-an', '-vf', 'scale=800:450:flags=lanczos:out_color_matrix=bt709', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709',
    '-c:v', 'libvpx-vp9', '-crf', '29', '-b:v', '0', '-g', '20', '-threads', '6', '-row-mt', '1', '-cpu-used', '3',
    '-fflags', '+bitexact', path,
  ], { input: Buffer.concat(frames) });
  renameSync(path, `web/assets/${name}.webm`);
}
