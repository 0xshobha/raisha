import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause, RotateCcw, Download } from 'lucide-react';

interface PlayerProps {
  question?: string;
  audio?: string;
  id: string;
}

export default function Player({ id, question, audio }: PlayerProps) {
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [speed, setSpeed] = useState<number>(1);
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let resource: string | undefined;

    setLoading(true);
    setError(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setWaveformPeaks([]);
    setBlobUrl(null);

    async function loadAudio() {
      try {
        const personal = id === 'agenda';
        const response = audio
          ? new Response(Uint8Array.from(atob(audio), (c) => c.charCodeAt(0)))
          : await fetch(personal ? '/api/agenda' : `/api/shifts/${id}/voice`, {
              ...(personal || question
                ? {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(personal ? { action: 'listen' } : { question }),
                  }
                : {}),
              signal: controller.signal,
            });

        if (!response.ok) {
          throw new Error(`Failed to fetch audio (${response.status})`);
        }

        const arrayBuffer = await response.arrayBuffer();
        if (controller.signal.aborted) return;

        // Create blob URL for audio element
        const blob = new Blob([arrayBuffer], { type: 'audio/ogg' });
        const url = URL.createObjectURL(blob);
        resource = url;
        setBlobUrl(url);

        // Decode audio for waveform via Web Audio API
        const AudioContextClass =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const audioCtx = new AudioContextClass();
        audioCtxRef.current = audioCtx;

        const decodedBuffer = await audioCtx.decodeAudioData(arrayBuffer);
        if (controller.signal.aborted) return;

        const rawData = decodedBuffer.getChannelData(0);
        const numBars = Math.min(rawData.length, 100);
        const blockSize = Math.floor(rawData.length / numBars);
        const peaks: number[] = [];

        for (let i = 0; i < numBars; i++) {
          let sum = 0;
          for (let j = 0; j < blockSize; j++) {
            sum += Math.abs(rawData[i * blockSize + j]);
          }
          peaks.push(sum / blockSize);
        }

        const maxPeak = Math.max(...peaks, 0.01);
        const normalizedPeaks = peaks.map((p) => Math.max(0.05, Math.min(1, p / maxPeak)));

        setWaveformPeaks(normalizedPeaks);
        setLoading(false);
      } catch (err: unknown) {
        if (controller.signal.aborted) return;
        if (!resource) setError('Voice unavailable');
        setLoading(false);
      }
    }

    void loadAudio();

    return () => {
      controller.abort();
      if (resource) URL.revokeObjectURL(resource);
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [id, retry, question, audio]);

  useEffect(() => {
    if (blobUrl && audioRef.current) {
      audioRef.current.playbackRate = speed;
    }
  }, [speed, blobUrl]);

  const togglePlay = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      document.querySelectorAll('audio').forEach((a) => {
        if (a !== audioRef.current) a.pause();
      });
      audioRef.current
        .play()
        .then(() => {
          setIsPlaying(true);
        })
        .catch(() => {
          setError('Playback failed');
        });
    }
  };

  const handleRewind = () => {
    if (!audioRef.current) return;
    audioRef.current.currentTime = Math.max(0, audioRef.current.currentTime - 10);
  };

  const cycleSpeed = () => {
    const speeds = [1, 1.25, 1.5, 2];
    const currentIndex = speeds.indexOf(speed);
    const nextSpeed = speeds[(currentIndex + 1) % speeds.length];
    setSpeed(nextSpeed);
  };

  const handleTimeUpdate = () => {
    if (audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    if (audioRef.current) {
      setDuration(audioRef.current.duration);
    }
  };

  const handleEnded = () => {
    setIsPlaying(false);
  };

  const handleWaveformClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!audioRef.current || !duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const percentage = Math.max(0, Math.min(1, clickX / rect.width));
    audioRef.current.currentTime = percentage * duration;
    setCurrentTime(audioRef.current.currentTime);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!audioRef.current || !duration) return;
    if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) e.preventDefault();
    if (e.key === 'ArrowRight') {
      audioRef.current.currentTime = Math.min(duration, audioRef.current.currentTime + 5);
    } else if (e.key === 'ArrowLeft') {
      audioRef.current.currentTime = Math.max(0, audioRef.current.currentTime - 5);
    } else if (e.key === 'Home') {
      audioRef.current.currentTime = 0;
    } else if (e.key === 'End') {
      audioRef.current.currentTime = duration;
    } else if (e.key === ' ') {
      e.preventDefault();
      togglePlay();
    }
  };

  const formatTime = (secs: number) => {
    if (!Number.isFinite(secs) || secs < 0) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const downloadOgg = () => {
    if (!blobUrl) return;
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = id === 'agenda' ? 'raisha-today.ogg' : `shift-${id}-${question ? 'answer' : 'voice'}.ogg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };
  if (loading) return <div className="player">Preparing audio…</div>;
  if (error || !blobUrl)
    return (
      <div className="player">
        {error}
        <button onClick={() => setRetry((v) => v + 1)}>Retry audio</button>
      </div>
    );
  const ratio = duration ? currentTime / duration : 0;
  return (
    <div className="player">
      <audio
        src={blobUrl}
        ref={audioRef}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onEnded={handleEnded}
        onError={() => setError('Playback unavailable')}
        onPause={() => setIsPlaying(false)}
      />
      <button
        className="roundPlay"
        aria-label={isPlaying ? 'Pause' : question ? 'Play answer' : 'Play briefing'}
        onClick={togglePlay}
      >
        {isPlaying ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
      </button>
      <div
        className="signal"
        role="slider"
        aria-label="Seek briefing"
        aria-valuemin={0}
        aria-valuemax={duration}
        aria-valuenow={currentTime}
        tabIndex={0}
        onKeyDown={handleKeyDown}
      >
        <svg viewBox="0 0 450 36" preserveAspectRatio="none" onClick={handleWaveformClick}>
          {waveformPeaks.length ? (
            waveformPeaks.map((p, i) => (
              <rect
                key={i}
                x={i * 4.5}
                y={18 - p * 17}
                width={2.6}
                height={p * 34}
                rx={1.3}
                fill={i / 100 < ratio ? 'white' : '#a8bee9'}
              />
            ))
          ) : (
            <>
              <rect y={16} height={4} width={450} fill="#8299d0" />
              <rect y={16} height={4} width={450 * ratio} fill="white" />
            </>
          )}
        </svg>
      </div>
      <span className="clock">
        {formatTime(currentTime)} / {formatTime(duration)}
      </span>
      <button aria-label="Back ten seconds" onClick={handleRewind}>
        <RotateCcw size={16} />
      </button>
      <button aria-label="Playback speed" onClick={cycleSpeed} className="speed">
        {speed}×
      </button>
      <button aria-label="Download audio" onClick={downloadOgg}>
        <Download size={16} />
      </button>
    </div>
  );
}
