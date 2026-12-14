import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { Layout } from '../components/Layout';
import { engine, formatKES } from '../services/engine';
import { audio } from '../services/audio';
import { GameType } from '../types';
import { ShieldCheck, Users, Plane } from 'lucide-react';
import { Link } from 'react-router-dom';

interface SimPlayer {
  name: string;
  bet: number;
  target: number;
  cashedOut: boolean;
}

const BOT_NAMES = [
  'Martin William',
  'Mwangi',
  'Mkubwa T',
  'Karani',
  'Sambejo',
];

const GRID_STEPS = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];

export default function Crash() {
  const [balance, setBalance] = useState<number>(engine.getSession().balance);
  const [betAmount, setBetAmount] = useState<number>(500);
  const [cashOutAt, setCashOutAt] = useState<number>(2.0);
  const [autoCashOutEnabled, setAutoCashOutEnabled] = useState<boolean>(false);
  const [gameState, setGameState] = useState<'IDLE' | 'RUNNING' | 'CRASHED'>('IDLE');
  const [history, setHistory] = useState<number[]>([2.45, 1.18, 6.84, 1.92, 14.2, 1.35, 3.1]);
  const [simPlayers, setSimPlayers] = useState<SimPlayer[]>([]);

  const [mode, setMode] = useState<'MANUAL' | 'AUTO'>('MANUAL');
  const [autoActive, setAutoActive] = useState(false);
  const [autoBetCount, setAutoBetCount] = useState<number>(0);
  const [autoBetsRemaining, setAutoBetsRemaining] = useState<number>(0);

  const autoStateRef = useRef({ active: false, count: 0, remaining: 0 });
  const cashOutConfigRef = useRef({ enabled: false, target: 2.0 });
  const multiplierRef = useRef<number>(1.0);
  const crashPointRef = useRef<number>(1.0);
  const startTimeRef = useRef<number>(0);
  const lastActionTimeRef = useRef<number>(0);
  const requestRef = useRef<number>(0);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const isCashOutProcessing = useRef<boolean>(false);
  const isGameRunning = useRef<boolean>(false);
  const hasCashedOutRef = useRef<boolean>(false);
  const activeStakeRef = useRef<number>(500);
  const mounted = useRef<boolean>(true);

  const multTextRef = useRef<HTMLDivElement>(null);
  const speedRef = useRef<number>(0.075);
  const botsRef = useRef<SimPlayer[]>([]);
  const lastSyncRef = useRef<number>(0);
  const lastFrameRef = useRef<{ t: number; m: number; crashed: boolean }>({ t: 0, m: 1, crashed: false });

  // The big multiplier readout is written straight to the DOM every frame, so React doesn't
  // have to re-render the whole page 60 times a second
  const writeMultiplier = (m: number) => {
    if (multTextRef.current) multTextRef.current.textContent = `${m.toFixed(2)}×`;
  };

  useLayoutEffect(() => {
    writeMultiplier(1.0);
  }, []);

  const [displayMultiplier, setDisplayMultiplier] = useState<number>(1.0);
  const [cashedMultiplier, setCashedMultiplier] = useState<number | null>(null);

  useEffect(() => {
    return engine.subscribe((s) => setBalance(s.balance));
  }, []);

  useEffect(() => {
    autoStateRef.current = { active: autoActive, count: autoBetCount, remaining: autoBetsRemaining };
  }, [autoActive, autoBetCount, autoBetsRemaining]);

  useEffect(() => {
    cashOutConfigRef.current = {
      enabled: mode === 'AUTO' || autoCashOutEnabled,
      target: Math.max(1.01, cashOutAt),
    };
  }, [mode, autoCashOutEnabled, cashOutAt]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
      if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
      isGameRunning.current = false;
      audio.stopEngine();
      setAutoActive(false);
    };
  }, []);

  useEffect(() => {
    if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
    if (autoActive && gameState === 'IDLE' && !isGameRunning.current) {
      const { count, remaining } = autoStateRef.current;
      if (count === 0 || remaining > 0) {
        autoTimerRef.current = setTimeout(() => {
          if (!mounted.current || isGameRunning.current) return;
          if (engine.getSession().balance >= betAmount && betAmount > 0) {
            startRound();
            if (count > 0) setAutoBetsRemaining((prev) => Math.max(0, prev - 1));
          } else {
            setAutoActive(false);
          }
        }, 900);
      } else {
        setAutoActive(false);
      }
    }
    return () => {
      if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
    };
  }, [gameState, autoActive, betAmount]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return;

    // Assigning canvas.width/height wipes the canvas, so only do it when the size really changed,
    // and repaint the last frame straight away so a resize never leaves a blank or wrong frame.
    const syncCanvasSize = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = parent.getBoundingClientRect();
      const nextW = Math.max(1, Math.floor(rect.width * dpr));
      const nextH = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width === nextW && canvas.height === nextH) return;
      canvas.width = nextW;
      canvas.height = nextH;
      const { t, m, crashed } = lastFrameRef.current;
      drawGraph(t, m, crashed);
    };

    syncCanvasSize();
    const observer = new ResizeObserver(syncCanvasSize);
    observer.observe(parent);
    window.addEventListener('resize', syncCanvasSize);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', syncCanvasSize);
    };
  }, []);

  const startRound = () => {
    const now = Date.now();
    if (now - lastActionTimeRef.current < 200) return;
    if (!mounted.current || isGameRunning.current) return;

    if (betAmount <= 0) return;
    if (!engine.deductStake(betAmount)) {
      setAutoActive(false);
      return;
    }

    lastActionTimeRef.current = now;

    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    if (requestRef.current) {
      cancelAnimationFrame(requestRef.current);
    }

    audio.playBet();
    audio.startEngine();
    activeStakeRef.current = betAmount;

    const r = engine.peekNextRandom();
    crashPointRef.current = engine.getCrashPoint(r);
    speedRef.current = engine.getSession().settings.instantBet ? 0.16 : 0.075;

    const bots = BOT_NAMES.map((name) => ({
      name,
      bet: [500, 1000, 2500, 5000, 10000][Math.floor(Math.random() * 5)],
      target: +(1.3 + Math.random() * 4.5).toFixed(2),
      cashedOut: false,
    }));
    setSimPlayers(bots);
    botsRef.current = bots;
    lastFrameRef.current = { t: 0, m: 1, crashed: false };
    lastSyncRef.current = 0;
    writeMultiplier(1.0);

    multiplierRef.current = 1.0;
    startTimeRef.current = performance.now();
    isCashOutProcessing.current = false;
    hasCashedOutRef.current = false;
    isGameRunning.current = true;

    setCashedMultiplier(null);
    setDisplayMultiplier(1.0);
    setGameState('RUNNING');

    requestRef.current = requestAnimationFrame(animate);
  };

  const animate = (time: number) => {
    if (!isGameRunning.current || !mounted.current) return;

    // Speed is locked in at round start (speedRef) so the multiplier can never jump mid-round
    const elapsed = Math.max(0, (time - startTimeRef.current) / 1000);
    const currentMult = Math.exp(speedRef.current * elapsed);

    multiplierRef.current = currentMult;
    audio.updateEngine(currentMult);

    const { enabled: autoCashEnabled, target: autoCashTarget } = cashOutConfigRef.current;

    if (
      !hasCashedOutRef.current &&
      autoCashEnabled &&
      autoCashTarget >= 1.01 &&
      currentMult >= autoCashTarget &&
      autoCashTarget <= crashPointRef.current
    ) {
      executeCashOut(autoCashTarget);
    }

    // Bots live in a ref; React state is only touched on the frame where one actually cashes out
    let botCashedOut = false;
    for (const p of botsRef.current) {
      if (!p.cashedOut && currentMult >= p.target && p.target <= crashPointRef.current) {
        p.cashedOut = true;
        botCashedOut = true;
      }
    }
    if (botCashedOut) setSimPlayers(botsRef.current.map((p) => ({ ...p })));

    if (currentMult >= crashPointRef.current) {
      handleCrash(crashPointRef.current);
    } else {
      drawGraph(elapsed, currentMult, false);
      writeMultiplier(currentMult);
      // The money labels in the side panel only need ~10 updates per second
      if (time - lastSyncRef.current >= 100) {
        lastSyncRef.current = time;
        setDisplayMultiplier(currentMult);
      }
      requestRef.current = requestAnimationFrame(animate);
    }
  };

  const handleCrash = (finalMult: number) => {
    isGameRunning.current = false;
    audio.stopEngine();
    if (requestRef.current) cancelAnimationFrame(requestRef.current);

    // Draw the exact moment the curve hits the crash point, not this frame's overshoot
    const crashT = Math.max(0, Math.log(Math.max(1, finalMult)) / speedRef.current);
    drawGraph(crashT, finalMult, true);
    writeMultiplier(finalMult);

    if (mounted.current) {
      multiplierRef.current = finalMult;
      setDisplayMultiplier(finalMult);
      setGameState('CRASHED');
      setHistory((prev) => [finalMult, ...prev].slice(0, 10));
    }

    if (!hasCashedOutRef.current) {
      audio.playFlyAway();
      engine.settleDeductedBet(
        GameType.CRASH,
        activeStakeRef.current,
        0,
        `Aviator Flew Away @ ${finalMult.toFixed(2)}x`
      );
    }

    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    resetTimerRef.current = setTimeout(() => {
      if (mounted.current && !isGameRunning.current) {
        setGameState('IDLE');
        drawGraph(0, 1, false); // back to an empty grid for the next flight
      }
    }, 1100);
  };

  const executeCashOut = (targetMult?: number) => {
    const now = Date.now();
    if (!targetMult && now - lastActionTimeRef.current < 200) return;
    if (!isGameRunning.current || isCashOutProcessing.current || hasCashedOutRef.current) return;

    lastActionTimeRef.current = now;
    const rawMult = targetMult ?? multiplierRef.current;
    const finalMult = Math.min(crashPointRef.current, Math.max(1.01, +rawMult.toFixed(2)));

    isCashOutProcessing.current = true;
    hasCashedOutRef.current = true;

    audio.stopEngine();
    audio.playWin();
    engine.settleDeductedBet(
      GameType.CRASH,
      activeStakeRef.current,
      finalMult,
      `Aviator Cashed Out @ ${finalMult.toFixed(2)}x`
    );

    if (mounted.current) {
      setCashedMultiplier(finalMult);
    }
  };

  const drawGraph = (t: number, m: number, crashed: boolean) => {
    lastFrameRef.current = { t, m, crashed };

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvas.width;
    const h = canvas.height;
    const k = speedRef.current;

    // Always start from a clean, untransformed context
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const padLeft = 44 * dpr;
    const padRight = 24 * dpr;
    const padTop = 26 * dpr;
    const padBottom = 30 * dpr;
    const graphW = Math.max(10, w - padLeft - padRight);
    const graphH = Math.max(10, h - padTop - padBottom);
    const baseY = padTop + graphH;

    // Y follows the multiplier. X stays fixed for the first ~10s, then compresses so the
    // plane parks at 85% of the width instead of flying off the right edge.
    const maxScaleY = Math.max(2.0, m * 1.25);
    const maxT = Math.max(12, t / 0.85);
    const yRange = maxScaleY - 1;
    const yFor = (mult: number) => baseY - ((mult - 1) / yRange) * graphH;

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1 * dpr;
    ctx.fillStyle = '#64748b';
    ctx.font = `600 ${10 * dpr}px "JetBrains Mono", monospace`;

    // Grid lines sit on round numbers (1x, 2x, 5x...) and slide smoothly, instead of the labels
    // changing value every frame
    const step = GRID_STEPS.find((s) => yRange / s <= 5) ?? 5000;
    const gridLine = (v: number) => {
      const yPos = yFor(v);
      ctx.beginPath();
      ctx.moveTo(padLeft, yPos);
      ctx.lineTo(w - padRight, yPos);
      ctx.stroke();
      ctx.fillText(`${Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1)}x`, 6 * dpr, yPos + 3 * dpr);
    };
    gridLine(1);
    for (let v = Math.max(step, Math.ceil(1 / step) * step); v <= maxScaleY; v += step) {
      if (v > 1.0001) gridLine(v);
    }

    if (!crashed && t <= 0 && m <= 1.0) return;

    const strokeColor = crashed ? '#f43f5e' : hasCashedOutRef.current ? '#10b981' : '#10b981';
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 4 * dpr;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Plot the real curve m(τ) = e^(kτ) for τ in [0, t]
    ctx.beginPath();
    ctx.moveTo(padLeft, baseY);

    const steps = 120;
    let endX = padLeft;
    let endY = baseY;
    for (let i = 1; i <= steps; i++) {
      const stepT = (t * i) / steps;
      endX = padLeft + (stepT / maxT) * graphW;
      endY = yFor(Math.exp(k * stepT));
      ctx.lineTo(endX, endY);
    }
    ctx.stroke();

    const grad = ctx.createLinearGradient(0, padTop, 0, baseY);
    if (crashed) {
      grad.addColorStop(0, 'rgba(244, 63, 94, 0.28)');
      grad.addColorStop(1, 'rgba(244, 63, 94, 0.0)');
    } else if (hasCashedOutRef.current) {
      grad.addColorStop(0, 'rgba(16, 185, 129, 0.28)');
      grad.addColorStop(1, 'rgba(16, 185, 129, 0.0)');
    } else {
      grad.addColorStop(0, 'rgba(245, 158, 11, 0.30)');
      grad.addColorStop(1, 'rgba(245, 158, 11, 0.0)');
    }
    ctx.fillStyle = grad;
    ctx.lineTo(endX, baseY);
    ctx.lineTo(padLeft, baseY);
    ctx.closePath();
    ctx.fill();

    if (crashed) {
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.55)';
      ctx.lineWidth = 2.5 * dpr;
      ctx.arc(endX, endY, 15 * dpr, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.fillStyle = '#f43f5e';
      ctx.arc(endX, endY, 6.5 * dpr, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.save();
      ctx.translate(endX, endY);

      // Nose follows the real slope of the curve at the plane's position
      const slopeDx = graphW / maxT;
      const slopeDy = -((k * m) / yRange) * graphH;
      const climbAngle = Math.min(-0.12, Math.max(-1.1, Math.atan2(slopeDy, slopeDx)));
      ctx.rotate(climbAngle);

      const flameLen = (14 + Math.sin(t * 28) * 4) * dpr;

      // Animated engine exhaust
      ctx.beginPath();
      ctx.fillStyle = 'rgba(251, 191, 36, 0.85)';
      ctx.ellipse(-flameLen * 0.75, 0, flameLen * 0.65, 3.5 * dpr, 0, 0, Math.PI * 2);
      ctx.fill();

      // Wide top-down aircraft silhouette
      ctx.beginPath();
      ctx.moveTo(23 * dpr, 0);
      ctx.lineTo(6 * dpr, -3 * dpr);

      // Right wing
      ctx.lineTo(-2 * dpr, -19 * dpr);
      ctx.lineTo(-9 * dpr, -20 * dpr);
      ctx.lineTo(-7 * dpr, -3 * dpr);

      // Rear fuselage and tail
      ctx.lineTo(-17 * dpr, -4 * dpr);
      ctx.lineTo(-23 * dpr, -10 * dpr);
      ctx.lineTo(-26 * dpr, -9 * dpr);
      ctx.lineTo(-22 * dpr, 0);
      ctx.lineTo(-26 * dpr, 9 * dpr);
      ctx.lineTo(-23 * dpr, 10 * dpr);
      ctx.lineTo(-17 * dpr, 4 * dpr);

      // Left wing
      ctx.lineTo(-7 * dpr, 3 * dpr);
      ctx.lineTo(-9 * dpr, 20 * dpr);
      ctx.lineTo(-2 * dpr, 19 * dpr);
      ctx.lineTo(6 * dpr, 3 * dpr);
      ctx.closePath();

      ctx.fillStyle = hasCashedOutRef.current ? '#10b981' : '#f43f5e';
      ctx.fill();
      ctx.lineWidth = 1.5 * dpr;
      ctx.strokeStyle = '#d1fae5';
      ctx.stroke();

      // Cockpit near the nose
      ctx.beginPath();
      ctx.fillStyle = '#d1fae5';
      ctx.ellipse(13 * dpr, 0, 5 * dpr, 1.8 * dpr, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore(); // the original never restored, so the transform piled up every frame
    }
  };

  const toggleAuto = () => {
    if (autoActive) {
      setAutoActive(false);
    } else {
      setAutoCashOutEnabled(true);
      setAutoBetsRemaining(autoBetCount === 0 ? 999999 : autoBetCount);
      setAutoActive(true);
    }
  };

  const isRoundBusy = gameState === 'RUNNING';

  return (
    <Layout>
      <div className="bg-[#0d1322] rounded-2xl border border-white/10 overflow-hidden shadow-2xl">
        <div className="flex flex-col-reverse lg:flex-row min-h-[520px]">
          {/* Left Control Panel */}
          <div className="w-full lg:w-[340px] bg-[#131c31] p-4 sm:p-5 flex flex-col justify-between border-t lg:border-t-0 lg:border-r border-white/10 shrink-0">
            <div className="flex flex-col gap-4">
              {/* Manual / Auto Tabs */}
              <div className="grid grid-cols-2 gap-1 bg-[#070b14] p-1 rounded-xl border border-white/10">
                <button
                  type="button"
                  onClick={() => setMode('MANUAL')}
                  disabled={autoActive || isRoundBusy}
                  className={`py-2 rounded-lg text-xs font-bold ${
                    mode === 'MANUAL' ? 'bg-[#10b981] text-[#070b14]' : 'text-[#94a3b8] hover:text-white'
                  }`}
                >
                  Manual Bet
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('AUTO');
                    setAutoCashOutEnabled(true);
                  }}
                  disabled={autoActive || isRoundBusy}
                  className={`py-2 rounded-lg text-xs font-bold ${
                    mode === 'AUTO' ? 'bg-[#10b981] text-[#070b14]' : 'text-[#94a3b8] hover:text-white'
                  }`}
                >
                  Auto Bet
                </button>
              </div>

              {/* Bet Amount with Quick KES Chips */}
              <div>
                <div className="flex justify-between text-xs font-semibold text-[#94a3b8] mb-1.5">
                  <span>Bet Amount (KES)</span>
                  <span className="font-mono text-[#34d399] font-bold tabular-nums">
                    {formatKES(betAmount)}
                  </span>
                </div>
                <div className="flex h-11 bg-[#070b14] border border-white/10 focus-within:border-[#10b981] rounded-xl overflow-hidden">
                  <input
                    type="number"
                    value={betAmount}
                    onChange={(e) => setBetAmount(Math.max(0, Number(e.target.value)))}
                    disabled={isRoundBusy || autoActive}
                    className="flex-1 bg-transparent px-3 text-sm font-mono font-bold text-white outline-none min-w-0"
                  />
                  <button
                    type="button"
                    onClick={() => setBetAmount(Math.max(10, +(betAmount / 2).toFixed(0)))}
                    disabled={isRoundBusy || autoActive}
                    className="px-3 bg-[#131c31] hover:bg-[#1d2a47] text-xs font-bold text-[#94a3b8] hover:text-white border-l border-white/10"
                  >
                    ½
                  </button>
                  <button
                    type="button"
                    onClick={() => setBetAmount(+(betAmount * 2).toFixed(0))}
                    disabled={isRoundBusy || autoActive}
                    className="px-3 bg-[#131c31] hover:bg-[#1d2a47] text-xs font-bold text-[#94a3b8] hover:text-white border-l border-white/10"
                  >
                    2×
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-1.5 mt-2">
                  {[100, 500, 1000, 5000].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setBetAmount(chip)}
                      disabled={isRoundBusy || autoActive}
                      className="py-1.5 bg-[#070b14] hover:bg-[#1d2a47] border border-white/10 rounded-lg text-[11px] font-mono font-bold text-[#34d399] tabular-nums"
                    >
                      {formatKES(chip, 0)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Auto Cashout Toggle + Input */}
              <div>
                <div className="flex items-center justify-between text-xs font-medium text-[#94a3b8] mb-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (mode === 'MANUAL') setAutoCashOutEnabled((prev) => !prev);
                    }}
                    disabled={isRoundBusy || autoActive || mode === 'AUTO'}
                    className="flex items-center gap-2 text-left"
                  >
                    <span
                      className={`w-7 h-4 rounded-full p-0.5 transition-colors flex items-center ${
                        mode === 'AUTO' || autoCashOutEnabled
                          ? 'bg-[#10b981]'
                          : 'bg-[#070b14] border border-white/15'
                      }`}
                    >
                      <span
                        className={`w-2.5 h-2.5 rounded-full bg-white transition-transform ${
                          mode === 'AUTO' || autoCashOutEnabled ? 'translate-x-3' : 'translate-x-0'
                        }`}
                      />
                    </span>
                    <span className="text-white font-semibold">Auto Cash Out</span>
                  </button>
                  <span className="font-mono text-[#10b981] tabular-nums">
                    {mode === 'AUTO' || autoCashOutEnabled
                      ? `Target: ${cashOutAt.toFixed(2)}×`
                      : 'Manual Mode'}
                  </span>
                </div>
                <div
                  className={`flex h-11 bg-[#070b14] border border-white/10 focus-within:border-[#10b981] rounded-xl overflow-hidden transition-opacity ${
                    mode === 'MANUAL' && !autoCashOutEnabled ? 'opacity-50' : 'opacity-100'
                  }`}
                >
                  <input
                    type="number"
                    step="0.1"
                    min="1.01"
                    value={cashOutAt}
                    onChange={(e) => setCashOutAt(Math.max(1.01, Number(e.target.value)))}
                    disabled={isRoundBusy || autoActive || (mode === 'MANUAL' && !autoCashOutEnabled)}
                    className="flex-1 bg-transparent px-3 text-sm font-mono font-bold text-white outline-none min-w-0"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setAutoCashOutEnabled(true);
                      setCashOutAt(2.0);
                    }}
                    disabled={isRoundBusy || autoActive}
                    className="px-2.5 bg-[#131c31] hover:bg-[#1d2a47] text-xs font-bold text-[#94a3b8] hover:text-white border-l border-white/10"
                  >
                    2.0×
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAutoCashOutEnabled(true);
                      setCashOutAt(5.0);
                    }}
                    disabled={isRoundBusy || autoActive}
                    className="px-2.5 bg-[#131c31] hover:bg-[#1d2a47] text-xs font-bold text-[#94a3b8] hover:text-white border-l border-white/10"
                  >
                    5.0×
                  </button>
                </div>
              </div>

              {mode === 'AUTO' && (
                <div>
                  <label className="block text-xs font-medium text-[#94a3b8] mb-1.5">
                    Number of Rounds (0 = Infinite)
                  </label>
                  <input
                    type="number"
                    value={autoBetCount}
                    onChange={(e) => setAutoBetCount(Math.max(0, Number(e.target.value)))}
                    disabled={autoActive}
                    className="w-full h-11 bg-[#070b14] border border-white/10 rounded-xl px-3 text-sm font-mono font-bold text-white outline-none"
                  />
                </div>
              )}

              {/* Primary Action CTA: order-first on mobile for thumb reach, natural flow on desktop */}
              <div className="order-first lg:order-none">
                {mode === 'MANUAL' ? (
                  gameState === 'RUNNING' ? (
                    cashedMultiplier !== null ? (
                      <button
                        type="button"
                        disabled
                        className="w-full h-14 bg-[#10b981]/20 border-2 border-[#10b981] text-[#10b981] font-extrabold text-xs sm:text-sm rounded-xl flex flex-col items-center justify-center leading-tight"
                      >
                        <span>CASHED OUT @ {cashedMultiplier.toFixed(2)}×</span>
                        <span className="text-xs font-mono tabular-nums mt-0.5">
                          WON +{formatKES(activeStakeRef.current * cashedMultiplier)}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => executeCashOut()}
                        className="w-full h-14 bg-[#10b981] hover:bg-[#059669] text-[#070b14] font-extrabold text-sm rounded-xl shadow-lg flex flex-col items-center justify-center leading-tight select-none"
                      >
                        <span>CASH OUT NOW</span>
                        <span className="text-xs font-mono tabular-nums mt-0.5">
                          {formatKES(activeStakeRef.current * displayMultiplier)} (
                          {displayMultiplier.toFixed(2)}×)
                        </span>
                      </button>
                    )
                  ) : gameState === 'CRASHED' ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
                        setGameState('IDLE');
                        startRound();
                      }}
                      className="w-full h-14 bg-[#f43f5e]/20 hover:bg-[#f43f5e]/30 border border-[#f43f5e] text-[#f43f5e] font-extrabold text-xs sm:text-sm rounded-xl flex flex-col items-center justify-center leading-tight"
                    >
                      <span>FLEW AWAY @ {displayMultiplier.toFixed(2)}×</span>
                      <span className="text-[11px] text-white mt-0.5">Click to Launch Next Flight</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={startRound}
                      disabled={betAmount <= 0}
                      className="w-full h-14 bg-gradient-to-r from-[#10b981] to-[#34d399] hover:from-[#059669] hover:to-[#10b981] text-[#070b14] font-extrabold text-sm rounded-xl shadow-lg flex items-center justify-center"
                    >
                      Place Bet ({formatKES(betAmount, 0)})
                    </button>
                  )
                ) : (
                  <div className="space-y-2">
                    {gameState === 'RUNNING' && cashedMultiplier === null && (
                      <button
                        type="button"
                        onClick={() => executeCashOut()}
                        className="w-full h-12 bg-[#10b981] hover:bg-[#059669] text-[#070b14] font-extrabold text-xs rounded-xl shadow-lg flex items-center justify-center gap-2 font-mono tabular-nums"
                      >
                        <span>MANUAL CASH OUT</span>
                        <span>({formatKES(activeStakeRef.current * displayMultiplier)})</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={toggleAuto}
                      className={`w-full h-14 font-extrabold text-sm rounded-xl shadow-lg flex items-center justify-center ${
                        autoActive
                          ? 'bg-[#f43f5e] text-white'
                          : 'bg-gradient-to-r from-[#10b981] to-[#34d399] text-[#070b14]'
                      }`}
                    >
                      {autoActive
                        ? `Stop Auto Bet (${autoBetsRemaining === 999999 ? '∞' : autoBetsRemaining})`
                        : 'Start Auto Bet'}
                    </button>
                  </div>
                )}
              </div>

              {/* Live Players in Round */}
              <div className="pt-3 border-t border-white/10 space-y-2">
                <div className="flex items-center justify-between text-xs text-[#94a3b8]">
                  <span className="flex items-center gap-1.5 font-bold text-white">
                    <Users className="w-3.5 h-3.5 text-[#10b981]" /> Players in Round
                  </span>
                  <span className="font-mono tabular-nums">
                    {simPlayers.length + (gameState === 'RUNNING' ? 1 : 0)}
                  </span>
                </div>
                <div className="space-y-1.5 max-h-32 overflow-y-auto no-scrollbar">
                  {simPlayers.map((p) => (
                    <div
                      key={p.name}
                      className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg bg-[#070b14] border border-white/5"
                    >
                      <span className="text-[#94a3b8] truncate pr-2">{p.name}</span>
                      <span
                        className={`font-mono tabular-nums shrink-0 ${
                          p.cashedOut ? 'text-[#10b981] font-extrabold' : 'text-[#34d399]'
                        }`}
                      >
                        {p.cashedOut
                          ? `+${formatKES(p.bet * p.target, 0)} (${p.target.toFixed(2)}×)`
                          : formatKES(p.bet, 0)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-white/10 flex items-center justify-between text-xs text-[#94a3b8] mt-4">
              <span>99.0% RTP · Aviator Crash</span>
              <Link to="/fairness" className="hover:text-white flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-[#10b981]" /> Verify
              </Link>
            </div>
          </div>

          {/* Right Interactive Aviator Stage */}
          <div className="flex-1 flex flex-col justify-between p-3.5 sm:p-6 relative min-h-[260px] sm:min-h-[420px] royal-surface">
            {/* Top History Multipliers */}
            <div className="flex items-center justify-between gap-2 z-10">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#34d399] shrink-0">
                <Plane className="w-4 h-4 text-[#f43f5e]" />
                <span>RECENT MULTIPLIERS</span>
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {history.map((h, i) => (
                  <span
                    key={i}
                    className={`px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-mono font-bold tabular-nums shrink-0 ${
                      h >= 2.0
                        ? 'bg-[#10b981]/20 text-[#10b981] border border-[#10b981]/40'
                        : 'bg-[#131c31] text-[#94a3b8] border border-white/10'
                    }`}
                  >
                    {h.toFixed(2)}×
                  </span>
                ))}
              </div>
            </div>

            {/* Canvas & Central Multiplier Readout */}
            <div className="relative flex-1 flex items-center justify-center my-2 sm:my-4 min-h-[190px] sm:min-h-[260px]">
              <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />

              <div className="relative z-10 text-center select-none px-4">
                <div
                  ref={multTextRef}
                  className={`text-4xl sm:text-7xl font-extrabold font-mono tabular-nums tracking-tight ${
                    gameState === 'CRASHED'
                      ? 'text-[#f43f5e]'
                      : cashedMultiplier !== null
                      ? 'text-[#10b981]'
                      : 'text-[#34d399]'
                  }`}
                />

                <div className="h-10 mt-2 flex items-center justify-center">
                  {gameState === 'CRASHED' && (
                    <div className="inline-block px-3.5 py-1 rounded-xl bg-[#f43f5e]/20 border border-[#f43f5e]/50 text-[#f43f5e] text-xs font-extrabold">
                      FLEW AWAY @ {displayMultiplier.toFixed(2)}×
                    </div>
                  )}

                  {cashedMultiplier !== null && (
                    <div className="inline-block px-3.5 py-1.5 rounded-xl bg-[#10b981]/20 border border-[#10b981] text-[#10b981] text-xs font-extrabold font-mono tabular-nums">
                      CASHED OUT +{formatKES(activeStakeRef.current * cashedMultiplier)} @{' '}
                      {cashedMultiplier.toFixed(2)}×
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Bottom Stage Bar */}
            <div className="flex items-center justify-between text-[11px] sm:text-xs text-[#94a3b8] pt-2 border-t border-white/10">
              <span>
                {mode === 'AUTO' || autoCashOutEnabled
                  ? `Auto Cash Out: ${cashOutAt.toFixed(2)}× (${formatKES(betAmount * cashOutAt)})`
                  : 'Mode: Manual Cash Out Anytime'}
              </span>
              <span>Max Multiplier: 10,000×</span>
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}