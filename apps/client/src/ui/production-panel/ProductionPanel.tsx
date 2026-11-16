import './ProductionPanel.css';
import { For, Show } from 'solid-js';
import { buildingLabel } from '../text';
import { gameStore } from '../../game/store/store.service';
import type { UnitKind } from '../../game/unit/unit.types';
import { Panel } from '@the-big-war/frontend/ui/panel/Panel';
import { populationCap } from '../../game/unit/unit.service';
import type { ProductionPanelProps } from './ProductionPanel.types';
import { UNIT_KINDS, UNIT_STATS } from '../../game/unit/unit.constants';

export type { ProductionPanelProps };

export const ProductionPanel = (props: ProductionPanelProps) => {
  const store = gameStore();
  const player = () => store.state.playerEmpire;
  const tile = () => props.controllers.selectedTile();
  const building = () => store.live.cellAt(tile())?.building ?? null;
  const kinds = () => {
    const current = building();
    return current ? UNIT_KINDS.filter(kind => UNIT_STATS[kind].producer === current.kind) : [];
  };
  const line = () => {
    const current = building();
    return current ? store.live.productionFor(current.id) : null;
  };
  const gold = () => store.state.empires[player()]?.gold ?? 0;
  const population = () => `${store.live.population(player())} / ${populationCap(store.state, player())}`;
  const progress = () => {
    const current = line();
    const kind = current?.queue[0];
    return current && kind ? Math.min(1, current.progress / UNIT_STATS[kind].trainSeconds) : 0;
  };
  const batches = () => {
    const runs: { kind: UnitKind; count: number }[] = [];
    for (const kind of line()?.queue ?? []) {
      const last = runs[runs.length - 1];
      if (last && last.kind === kind) last.count += 1;
      else runs.push({ kind, count: 1 });
    }
    return runs;
  };
  const train = (kind: UnitKind) => {
    const selected = tile();
    if (selected) props.controllers.run({ type: 'TrainUnit', empire: player(), tile: selected, kind });
  };
  const cancel = () => {
    const selected = tile();
    if (selected) props.controllers.run({ type: 'CancelUnit', empire: player(), tile: selected });
  };

  return (
    <Panel title={building() ? buildingLabel(building()!.kind) : 'Production'} kind={`Units ${population()}`} onClose={props.onClose}>
      <Show when={building()?.buildRemaining === 0} fallback={<div class="kit-empty">Still under construction</div>}>
        <div class="production-grid">
          <For each={kinds()}>
            {kind => (
              <button
                type="button"
                class="production-option"
                title={UNIT_STATS[kind].description}
                disabled={gold() < UNIT_STATS[kind].gold}
                onClick={() => train(kind)}
              >
                <strong>{UNIT_STATS[kind].name}</strong>
                <span class="kit-num">
                  {UNIT_STATS[kind].gold}g · {UNIT_STATS[kind].trainSeconds}s · {UNIT_STATS[kind].population} pop
                </span>
                <span class="production-stats kit-num">
                  HP {UNIT_STATS[kind].hp} · Armour {Math.round(UNIT_STATS[kind].armor * 100)}% · Range {UNIT_STATS[kind].weapon.range}
                </span>
              </button>
            )}
          </For>
        </div>
        <div class="production-queue">
          <div class="production-queue-head">
            <span class="kit-note">Queue · {line()?.queue.length ?? 0}</span>
            <Show when={(line()?.queue.length ?? 0) > 0}>
              <button type="button" class="kit-button is-ghost" onClick={cancel}>
                Cancel last
              </button>
            </Show>
          </div>
          <Show when={batches().length > 0} fallback={<span class="kit-note">Nothing in training</span>}>
            <ol class="production-list">
              <For each={batches()}>
                {(batch, index) => (
                  <li class="production-entry" classList={{ 'is-active': index() === 0 }}>
                    <div class="production-entry-row">
                      <span>{UNIT_STATS[batch.kind].name}</span>
                      <span class="kit-num">×{batch.count}</span>
                    </div>
                    <Show when={index() === 0}>
                      <div class="production-bar">
                        <div class="production-bar-fill" style={{ width: `${Math.round(progress() * 100)}%` }} />
                      </div>
                    </Show>
                  </li>
                )}
              </For>
            </ol>
          </Show>
        </div>
      </Show>
    </Panel>
  );
};
