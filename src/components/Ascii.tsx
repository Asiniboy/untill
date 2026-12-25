"use client";
import { useEffect, useRef, useState } from "react";
import { story } from "@/config/story";
import {
  AsciiEngine,
  acceptRoseHandoff,
  type ArtMode,
} from "@/lib/ascii-engine";
import { RoseEngine } from "@/lib/rose-engine";
export default function Ascii({
  mode,
  reduced,
  photoLayer,
  getIntensity,
  onReady,
}: {
  mode: ArtMode | "rose";
  reduced: boolean;
  photoLayer?: React.RefObject<HTMLDivElement | null>;
  getIntensity?: () => number;
  onReady?: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    const el = canvas.current!;
    setMissing(false);
    el.dataset.formed = "false";
    const options = {
      onMissing: () => {
        setMissing(true);
        el.dataset.formed = "true";
        onReady?.();
      },
      onReady: () => onReady?.(),
      photoLayer: photoLayer?.current,
      getIntensity,
    };
    const transfer = (e: Event) => acceptRoseHandoff((e as CustomEvent).detail);
    if (mode === "rose") window.addEventListener("rose-handoff", transfer);
    const engine =
      mode === "rose"
        ? new RoseEngine(el, reduced, options)
        : new AsciiEngine(el, mode, reduced, options);
    return () => {
      engine.destroy();
      window.removeEventListener("rose-handoff", transfer);
    };
  }, [mode, reduced, photoLayer, getIntensity, onReady]);
  return (
    <div className={`ascii-wrap living-art art-${mode}`} data-art-mode={mode}>
      <canvas
        ref={canvas}
        role="img"
        aria-label={
          mode === "rose"
            ? "A crimson rose blooming, made entirely of programming characters"
            : mode === "eyes"
              ? "Her own eyes, rendered in living ASCII"
              : mode === "portrait"
                ? "Her complete supplied wife1 portrait, rendered entirely in high-detail ASCII"
                : mode === "heart"
                  ? "A softly beating three-dimensional heart made from code"
                  : "Living ASCII becoming her original photograph"
        }
      />
      {missing && (
        <div className="missing-art" role="status">
          <span aria-hidden="true">{"{ ♡ }"}</span>
          <span className="sr-only">
            {mode === "eyes"
              ? story.placeholders.eyes
              : story.placeholders.portrait}
          </span>
        </div>
      )}
    </div>
  );
}
