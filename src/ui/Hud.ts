import { FLEET_LABELS, FLEET_LIMITS, type FleetCounts } from '../sim/Fleet';
import { VEHICLE_KINDS } from '../sim/Vehicle';
import type { SketchStyle } from '../render/sketch/SketchRenderer';
import type { ObjectiveMode } from '../sim/Objectives';
import { MAX_STARS, type WantedSnapshot } from '../sim/Wanted';

export interface HudCallbacks {
  onMap(id: string): void;
  onFleet(fleet: FleetCounts): void;
  onSpeed(scale: number): void;
  onPause(): void;
  onSketch(enabled: boolean): void;
  onStyle(style: SketchStyle): void;
  onNight(amount: number): void;
  onObjective(mode: ObjectiveMode | null): void;
  onRoutes(enabled: boolean): void;
  onHeatmap(enabled: boolean): void;
  onSignals(scale: number): void;
  onMapExport(): void;
  onMapImport(file: File): void;
  onEdit(): void;
  onShare(): void;
  onReplayRecord(): void;
  onReplayPlay(file: File): void;
  onReplayExport(): void;
  onDashStart(): void;
  onDashClose(): void;
  onPolice(enabled: boolean): void;
}

export interface DashHudState {
  timeLeft: number;
  score: number;
  multiplier: number;
  /** 0..1 share of the combo window still left. */
  combo: number;
  powers: { name: string; kind: string; left: number }[];
}

export interface DashSummary {
  rank: string;
  score: number;
  best: number;
  newBest: boolean;
  lines: string[];
}

export interface HudInit {
  maps: { id: string; name: string }[];
  mapId: string;
  fleet: FleetCounts;
  style: SketchStyle;
  night: number;
  sketch: boolean;
  police: boolean;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class Hud {
  private readonly status = $('status');
  private readonly pauseBtn = $<HTMLButtonElement>('pause-btn');
  private readonly speedBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-speed]')];
  private readonly sketch = $<HTMLInputElement>('sketch-toggle');
  private toastTimer = 0;
  private shownStars = 0;

  constructor(init: HudInit, cb: HudCallbacks) {
    const select = $<HTMLSelectElement>('map-select');
    for (const m of init.maps) select.add(new Option(m.name, m.id, false, m.id === init.mapId));
    select.addEventListener('change', () => {
      cb.onMap(select.value);
      select.blur();
    });
    const fleetRoot = $('fleet-controls');
    const inputs = new Map<string, HTMLInputElement>();
    const readFleet = (): FleetCounts => {
      const fleet = { ...init.fleet };
      for (const kind of VEHICLE_KINDS) fleet[kind] = Number(inputs.get(kind)!.value);
      return fleet;
    };
    for (const kind of VEHICLE_KINDS) {
      const label = document.createElement('label');
      label.className = 'row';
      const name = document.createElement('span');
      name.className = 'fleet-name';
      name.textContent = FLEET_LABELS[kind];
      const input = document.createElement('input');
      input.type = 'range';
      input.id = `${kind}-count`;
      input.min = '0';
      input.max = String(FLEET_LIMITS[kind]);
      input.value = String(init.fleet[kind]);
      const value = document.createElement('span');
      value.id = `${kind}-count-val`;
      value.textContent = input.value;
      label.append(name, input, value);
      fleetRoot.append(label);
      inputs.set(kind, input);
      input.addEventListener('input', () => {
        value.textContent = input.value;
        cb.onFleet(readFleet());
      });
      input.addEventListener('change', () => input.blur());
    }
    for (const b of this.speedBtns) b.addEventListener('click', () => cb.onSpeed(Number(b.dataset.speed)));
    this.pauseBtn.addEventListener('click', () => cb.onPause());
    this.sketch.checked = init.sketch;
    this.sketch.addEventListener('change', () => cb.onSketch(this.sketch.checked));
    const style = $<HTMLSelectElement>('style-select');
    style.value = init.style;
    style.addEventListener('change', () => cb.onStyle(style.value as SketchStyle));
    const night = $<HTMLInputElement>('night-range');
    night.value = String(init.night);
    night.addEventListener('input', () => cb.onNight(Number(night.value)));
    $<HTMLSelectElement>('objective-mode').addEventListener('change', (event) => {
      const value = (event.target as HTMLSelectElement).value;
      cb.onObjective(value ? (value as ObjectiveMode) : null);
    });
    $<HTMLInputElement>('route-toggle').addEventListener('change', (event) => cb.onRoutes((event.target as HTMLInputElement).checked));
    $<HTMLInputElement>('heat-toggle').addEventListener('change', (event) => cb.onHeatmap((event.target as HTMLInputElement).checked));
    const signals = $<HTMLInputElement>('signal-scale');
    signals.addEventListener('input', () => {
      $('signal-scale-val').textContent = `${signals.value}×`;
      cb.onSignals(Number(signals.value));
    });
    $('map-export').addEventListener('click', cb.onMapExport);
    $('map-import').addEventListener('click', () => $<HTMLInputElement>('map-file').click());
    $<HTMLInputElement>('map-file').addEventListener('change', async (event) => {
      const input = event.target as HTMLInputElement;
      if (input.files?.[0]) await cb.onMapImport(input.files[0]);
      input.value = '';
    });
    $('map-edit').addEventListener('click', cb.onEdit);
    $('map-share').addEventListener('click', cb.onShare);
    $('replay-record').addEventListener('click', cb.onReplayRecord);
    $('replay-play').addEventListener('click', () => $<HTMLInputElement>('replay-file').click());
    $<HTMLInputElement>('replay-file').addEventListener('change', async (event) => {
      const input = event.target as HTMLInputElement;
      if (input.files?.[0]) await cb.onReplayPlay(input.files[0]);
      input.value = '';
    });
    $('replay-export').addEventListener('click', cb.onReplayExport);
    const police = $<HTMLInputElement>('police-toggle');
    police.checked = init.police;
    police.addEventListener('change', () => { police.blur(); cb.onPolice(police.checked); });
    $('dash-start').addEventListener('click', (event) => { (event.currentTarget as HTMLElement).blur(); cb.onDashStart(); });
    $('dash-again').addEventListener('click', () => { this.hideDashResult(); cb.onDashStart(); });
    $('dash-close').addEventListener('click', () => { this.hideDashResult(); cb.onDashClose(); });
    const panel = $('panel-controls');
    $('panel-toggle').addEventListener('click', () => {
      panel.classList.toggle('collapsed');
      $('panel-toggle').textContent = panel.classList.contains('collapsed') ? '+' : '−';
    });
    if (matchMedia('(max-width: 700px), (pointer: coarse)').matches) panel.classList.add('collapsed');
  }

  setFleet(fleet: FleetCounts): void {
    for (const kind of VEHICLE_KINDS) {
      const input = $<HTMLInputElement>(`${kind}-count`);
      input.value = String(fleet[kind]);
      $(`${kind}-count-val`).textContent = input.value;
    }
  }
  setStatus(html: string): void { this.status.innerHTML = html; }
  setSpeed(scale: number): void { for (const b of this.speedBtns) b.classList.toggle('active', Number(b.dataset.speed) === scale); }
  setPaused(paused: boolean): void {
    this.pauseBtn.textContent = paused ? '继续' : '暂停';
    this.pauseBtn.classList.toggle('active', paused);
  }
  setSketch(enabled: boolean): void { this.sketch.checked = enabled; }
  setRecording(recording: boolean): void { $('replay-record').textContent = recording ? '停止记录' : '开始记录'; }
  addMap(id: string, name: string): void {
    const select = $<HTMLSelectElement>('map-select');
    if (![...select.options].some((o) => o.value === id)) select.add(new Option(name, id));
    select.value = id;
  }
  setDash(state: DashHudState | null): void {
    const root = $('dash');
    root.hidden = !state;
    $('dash-start').innerHTML = `${state ? '结束本局' : '开始「铅笔快跑」'}<small>G</small>`;
    if (!state) return;
    const time = $('dash-time');
    time.textContent = String(Math.ceil(state.timeLeft));
    time.classList.toggle('hurry', state.timeLeft <= 10);
    $('dash-score').textContent = String(state.score);
    $('dash-mult').textContent = `×${state.multiplier}`;
    $('dash-combo-bar').style.transform = `scaleX(${state.combo.toFixed(3)})`;
    $('dash-powers').innerHTML = state.powers.map((p) => `<span class="chip ${p.kind}">${p.name} ${Math.ceil(p.left)}s</span>`).join('');
  }

  setWanted(state: WantedSnapshot, driving: boolean): void {
    const root = $('wanted');
    const visible = driving && state.stars > 0;
    root.hidden = !visible;
    $('siren-glow').classList.toggle('on', visible && state.seen);
    if (!visible) {
      this.shownStars = 0;
      return;
    }
    if (state.stars !== this.shownStars) {
      $('wanted-stars').innerHTML = Array.from({ length: MAX_STARS }, (_, i) =>
        i < state.stars ? `<b class="${i >= this.shownStars ? 'new' : ''}">★</b>` : '<span>☆</span>').join('');
      this.shownStars = state.stars;
    }
    const searching = !state.seen;
    root.classList.toggle('searching', searching);
    $('wanted-note').textContent = state.bust > 0.05
      ? '快跑！即将被捕'
      : searching
        ? state.inZone ? `警方在搜索 · 逃出蓝圈 · 警车 ${state.units}` : `躲藏中 ${Math.round(state.evade * 100)}% · 警车 ${state.units}`
        : `被盯上了！警车 ${state.units}`;
    $('wanted-evade').style.transform = `scaleX(${searching ? state.evade.toFixed(3) : 0})`;
    $('wanted-bust').style.transform = `scaleX(${state.bust.toFixed(3)})`;
  }

  /** Floating comic-style text at a screen position. */
  pop(text: string, x: number, y: number, tone: 'good' | 'bad' | 'big' | 'combo' | '' = ''): void {
    const root = $('pops');
    if (root.childElementCount > 24) root.firstElementChild?.remove();
    const el = document.createElement('div');
    el.className = `pop ${tone}`;
    el.textContent = text;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.addEventListener('animationend', () => el.remove());
    root.append(el);
  }

  showDashResult(summary: DashSummary): void {
    $('dash-rank').textContent = summary.rank;
    $('dash-title').textContent = summary.newBest ? `新纪录！${summary.score} 分` : `${summary.score} 分`;
    $('dash-stats').innerHTML = [...summary.lines, `本图最佳 <b>${summary.best}</b>`].map((line) => `<div>${line}</div>`).join('');
    $('dash-result').hidden = false;
  }

  hideDashResult(): void { $('dash-result').hidden = true; }

  toast(message: string): void {
    const el = $('toast');
    el.textContent = message;
    el.classList.add('visible');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => el.classList.remove('visible'), 3200);
  }
}
