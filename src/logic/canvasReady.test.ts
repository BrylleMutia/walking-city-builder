import { CANVAS_READY_FALLBACK_MS, CANVAS_READY_FRAMES, canvasReadyStep } from './canvasReady';

interface Frame {
  recorded: boolean;
  width: number;
}
const blank: Frame = { recorded: false, width: 0 };
const sized: Frame = { recorded: false, width: 300 };
const both: Frame = { recorded: true, width: 300 };

/** Runs the check over a list of frames, 16 ms apart; returns the frame it turned ready on. */
function readyAt(frames: Frame[], frameMs = 16): number | null {
  let count = 0;
  for (let i = 0; i < frames.length; i++) {
    const step = canvasReadyStep(count, frames[i].recorded, frames[i].width, i * frameMs);
    count = step.sizedFrames;
    if (step.ready) return i;
  }
  return null;
}

describe('canvasReadyStep', () => {
  it('waits while the canvas has neither its drawing nor a surface', () => {
    expect(readyAt([blank, blank, blank, blank, blank])).toBeNull();
  });

  it('waits for the drawing even when the surface is there (the pack screen on Android)', () => {
    expect(readyAt([sized, sized, sized, sized, sized, sized])).toBeNull();
  });

  it('waits for the surface even when the drawing is there', () => {
    expect(readyAt([{ recorded: true, width: 0 }, { recorded: true, width: 0 }, { recorded: true, width: 0 }])).toBeNull();
  });

  it(`is ready ${CANVAS_READY_FRAMES} frames after both are there`, () => {
    expect(readyAt([sized, sized, sized, both, both, both, both])).toBe(3 + CANVAS_READY_FRAMES);
  });

  it('starts counting again when the surface goes away', () => {
    expect(readyAt([both, both, { recorded: true, width: 0 }, both, both, both])).toBe(5);
  });

  it('gives up waiting after the fallback delay', () => {
    const last = Math.ceil(CANVAS_READY_FALLBACK_MS / 16);
    expect(readyAt(Array(last + 2).fill(sized))).toBe(last);
  });
});
