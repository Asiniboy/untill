"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import NextImage from "next/image";
import gsap from "gsap";
import { story } from "@/config/story";
import { resetArtHandoff } from "@/lib/ascii-engine";
import Ascii from "./Ascii";
const Heart = dynamic(() => import("./Heart"), { ssr: false });
export default function Story() {
  const [revealDone, setRevealDone] = useState(false);
  const [scene, setScene] = useState(0),
    [ready, setReady] = useState(false),
    [transitioning, setTransitioning] = useState(false),
    [reduced, setReduced] = useState(false),
    [missing, setMissing] = useState(false),
    [muted, setMuted] = useState(false),
    [hasAudio, setHasAudio] = useState(false),
    [secret, setSecret] = useState(false),
    [hug, setHug] = useState(false);
  const content = useRef<HTMLDivElement>(null),
    audio = useRef<HTMLAudioElement | null>(null),
    locked = useRef(false),
    fade = useRef(0),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    photoLayer = useRef<HTMLDivElement>(null),
    letter = useRef<HTMLDivElement>(null),
    pointerStart = useRef<{ x: number; y: number } | null>(null);
  const markReady = useCallback(() => setReady(true), []);
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener("change", update);
    const image = new Image();
    image.src = story.images.final;
    image.onerror = () => setMissing(true);
    const eyes = new Image();
    eyes.src = story.images.eyes;
    const player = new Audio();
    player.loop = true;
    player.preload = "none";
    player.volume = 0;
    audio.current = player;
    const resize = () =>
      document.documentElement.style.setProperty(
        "--visible-height",
        `${window.visualViewport?.height || innerHeight}px`,
      );
    resize();
    window.visualViewport?.addEventListener("resize", resize);
    window.addEventListener("orientationchange", resize);
    return () => {
      media.removeEventListener("change", update);
      window.visualViewport?.removeEventListener("resize", resize);
      window.removeEventListener("orientationchange", resize);
      image.onerror = null;
      player.pause();
      cancelAnimationFrame(fade.current);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  useEffect(() => {
    if (scene !== 4) return;
    const revealTimer = setTimeout(
      () => setRevealDone(true),
      reduced ? 0 : story.duration.photoReveal * 1000,
    );
    const ctx = gsap.context(() => {
      gsap.fromTo(
        ".letter-section",
        { opacity: 0, y: reduced ? 0 : 14 },
        {
          opacity: 1,
          y: 0,
          duration: reduced ? 0.1 : 1.5,
          stagger: reduced ? 0 : 2.4,
          delay: reduced ? 0 : story.duration.photoReveal + 0.8,
        },
      );
    }, letter);
    return () => {
      clearTimeout(revealTimer);
      ctx.revert();
    };
  }, [scene, reduced]);
  function startAudio() {
    const p = audio.current;
    if (!p || p.src) return;
    p.src = story.music.path;
    p.play()
      .then(() => {
        setHasAudio(true);
        const start = performance.now();
        const tick = (t: number) => {
          p.volume = Math.min(
            story.music.volume,
            Math.max(0, (t - start) / 2500) * story.music.volume,
          );
          if (t - start < 2500) fade.current = requestAnimationFrame(tick);
        };
        fade.current = requestAnimationFrame(tick);
      })
      .catch(() => setHasAudio(false));
  }
  const next = useCallback(() => {
    if (locked.current || scene >= 4 || !ready || (scene === 2 && !secret))
      return;
    locked.current = true;
    setTransitioning(true);
    if (scene === 3) {
      setScene(4);
      setReady(false);
      window.scrollTo({ top: 0, behavior: "instant" });
      timer.current = setTimeout(() => {
        locked.current = false;
        setTransitioning(false);
      }, 700);
      return;
    }
    if (scene !== 3) window.dispatchEvent(new Event("story-release"));
    const duration = reduced ? 0.1 : story.duration.transition;
    gsap.to(content.current, { opacity: 0.18, duration });
    timer.current = setTimeout(() => {
      setScene((s) => s + 1);
      setReady(false);
      window.scrollTo({ top: 0, behavior: "instant" });
      gsap.set(content.current, { opacity: 1 });
      locked.current = false;
      setTransitioning(false);
    }, duration * 1000);
  }, [scene, ready, secret, reduced]);
  const unlock = useCallback(() => {
    setSecret(true);
    navigator.vibrate?.([25, 60, 25]);
  }, []);
  useEffect(() => {
    if (scene === 2 && secret && ready && !transitioning) {
      const afterHold = setTimeout(next, reduced ? 150 : 1300);
      return () => clearTimeout(afterHold);
    }
  }, [scene, secret, ready, transitioning, next, reduced]);
  function replay() {
    resetArtHandoff();
    setScene(0);
    setRevealDone(false);
    setReady(false);
    setSecret(false);
    setHug(false);
    locked.current = false;
    setTransitioning(false);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  // Preserve the new letter's order, weaving the original lines into related passages.
  const additions: Record<number, string[]> = {
    0: story.opening,
    2: story.eyes,
    3: story.previousLetter.slice(0, 5),
    5: story.distance.slice(0, 3),
    7: story.portrait,
    8: [story.artInteraction.eyes, story.artInteraction.portrait],
    9: [story.previousLetter[5], story.previousLetter[6]],
    10: [story.previousLetter[7], story.secret],
    11: story.previousLetter.slice(8, 10),
    12: [
      story.distance[3],
      story.previousLetter[10],
      story.ui.footnote,
      story.ui.photoNote,
    ],
  };
  return (
    <main
      className={
        scene === 4
          ? `story-final ${revealDone ? "" : "final-revealing"}`
          : "visual-story"
      }
      data-scene={scene}
      style={
        {
          "--rose": story.colors.accent,
          "--rose-bright": story.colors.bright,
        } as React.CSSProperties
      }
      onPointerDown={(e) => {
        if (!e.isPrimary) {
          pointerStart.current = null;
          return;
        }
        if (scene < 4) startAudio();
        pointerStart.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={(e) => {
        const target = e.target as HTMLElement;
        const start = pointerStart.current;
        pointerStart.current = null;
        if (
          scene < 4 &&
          scene !== 2 &&
          !target.closest("button") &&
          start &&
          Math.hypot(start.x - e.clientX, start.y - e.clientY) < 12
        )
          next();
      }}
    >
      <div
        ref={content}
        className={scene === 4 ? "final-content" : "visual-content"}
        key={scene}
      >
        {scene === 0 && (
          <Ascii mode="rose" reduced={reduced} onReady={markReady} />
        )}
        {scene === 1 && (
          <Ascii mode="eyes" reduced={reduced} onReady={markReady} />
        )}
        {scene === 2 && (
          <Heart
            secret={secret}
            reduced={reduced}
            onUnlock={unlock}
            onReady={markReady}
          />
        )}
        {scene === 3 && (
          <Ascii mode="portrait" reduced={reduced} onReady={markReady} />
        )}
        {scene === 4 && (
          <section className={`final-section ${hug ? "hugged" : ""}`}>
            <div className="final-photo">
              <div className="final-art">
                <div className="final-reveal-photo" ref={photoLayer}>
                  <div className="photo-frame">
                    {!missing ? (
                      <NextImage
                        unoptimized
                        width={2316}
                        height={3088}
                        src={story.images.final}
                        alt={story.wifeName || "My beautiful wife"}
                        onError={() => setMissing(true)}
                      />
                    ) : (
                      <div className="placeholder">
                        <span>♡</span>
                        <p>{story.placeholders.portrait}</p>
                      </div>
                    )}
                  </div>
                </div>
                <Ascii mode="final" reduced={reduced} photoLayer={photoLayer} />
              </div>
            </div>
            <div className="letter" ref={letter}>
              {story.letter.map((text, i) => (
                <div className="letter-section" key={text}>
                  <p className={i === 0 ? "salutation" : ""}>{text}</p>
                  {(additions[i] || []).map((line, j) => (
                    <p key={`${i}-${j}`} className="personal-line">
                      {line}
                    </p>
                  ))}
                </div>
              ))}
              <div className="letter-section">
                <button
                  className="continue hug-button"
                  onClick={() => setHug(true)}
                >
                  {story.buttons[4]}
                  <span aria-hidden="true">♡</span>
                </button>
                {hug && (
                  <div className="hug-message" role="status">
                    <p>{story.hug}</p>
                    <div className="hug-burst" aria-hidden="true">
                      {Array.from({ length: 16 }, (_, i) => (
                        <span
                          key={i}
                          style={{ "--i": i } as React.CSSProperties}
                        >
                          ♡
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <div className="signature">{story.signature}</div>
                <button className="text-button replay" onClick={replay}>
                  ↻ {story.replay}
                </button>
              </div>
            </div>
            <div className="petals" aria-hidden="true">
              {Array.from({ length: 10 }, (_, i) => (
                <i
                  key={i}
                  style={{ left: `${i * 11}%`, animationDelay: `${-i * 2}s` }}
                />
              ))}
            </div>
          </section>
        )}
      </div>
      {scene < 4 && (
        <>
          <button
            className={`scene-next ${ready && !transitioning && scene !== 2 ? "can-continue" : ""}`}
            disabled={!ready || transitioning || (scene === 2 && !secret)}
            aria-label="Continue to the next scene"
            onClick={() => {
              startAudio();
              next();
            }}
          >
            <span aria-hidden="true">⌄</span>
          </button>
          {scene === 2 && (
            <button
              className="accessible-action"
              onClick={unlock}
              aria-label={story.accessibleSecret}
            >
              {story.accessibleSecret}
            </button>
          )}
        </>
      )}
      <div className="quiet-controls">
        {hasAudio && (
          <button
            aria-label={muted ? "Unmute music" : "Mute music"}
            onClick={() => {
              setMuted(!muted);
              if (audio.current) audio.current.muted = !muted;
            }}
          >
            {muted ? "♫" : "♪"}
          </button>
        )}
        <button
          aria-label="Toggle fullscreen"
          onClick={() => {
            if (document.fullscreenElement)
              document.exitFullscreen?.().catch(() => {});
            else document.documentElement.requestFullscreen?.().catch(() => {});
          }}
        >
          ⛶
        </button>
      </div>
    </main>
  );
}
