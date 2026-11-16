import './TilePanel.css';
import { createSignal, Show } from 'solid-js';
import { ownerCss } from '../../render/theme';
import { buildingLabel, terrainLabel } from '../text';
import { Bar } from '@the-big-war/frontend/ui/bar/Bar';
import type { TilePanelProps } from './TilePanel.types';
import { gameStore } from '../../game/store/store.service';
import { Panel } from '@the-big-war/frontend/ui/panel/Panel';
import { hasUnlock } from '../../game/research/research.service';
import { trenchOccupants } from '../../game/trench/trench.service';
import { buildingState, ownNeighbourCount } from './TilePanel.utility';
import { boatsFrom, portBoatLimit } from '../../game/ship/ship.service';
import { portUpgradeCost, upgradeError } from '../../game/building/building.service';

export type { TilePanelProps };

export const TilePanel = (props: TilePanelProps) => {
  const store = gameStore();
  const [confirmDemolish, setConfirmDemolish] = createSignal(false);

  const tile = () => props.controllers.selectedTile();
  const cell = () => store.live.cellAt(tile());
  const player = () => store.state.playerEmpire;
  const isOwn = () => cell()?.owner === player();
  const isForeign = () => {
    const current = cell();
    return !!current && current.owner !== player() && current.owner >= 0;
  };
  const owner = () => {
    const current = cell();
    return current && current.owner >= 0 ? store.state.empires[current.owner] : null;
  };

  const building = () => cell()?.building ?? null;
  const canFire = () => {
    const current = building();
    return !!current && current.kind === 'cannon' && isOwn() && current.cooldown <= 0;
  };

  const upgradeBlocker = () => {
    const selected = tile();
    return selected ? upgradeError(store.state, player(), selected) : null;
  };
  const upgrade = () => {
    const selected = tile();
    if (!selected) return;
    props.controllers.run({ type: 'UpgradeBuilding', empire: player(), tile: selected });
  };

  const ownPort = () => {
    const current = building();
    return current?.kind === 'port' && isOwn() && current.buildRemaining <= 0 ? current : null;
  };
  const buildShip = () => {
    const selected = tile();
    if (!selected) return;
    props.controllers.run({ type: 'BuildShip', empire: player(), tile: selected });
  };

  const demolish = () => {
    const selected = tile();
    if (!selected) return;
    props.controllers.run({ type: 'DemolishBuilding', empire: player(), tile: selected });
    setConfirmDemolish(false);
  };

  const startFire = () => {
    const selected = tile();
    if (!selected) return;
    props.controllers.setTool({ kind: 'cannon', from: selected });
    props.onClose();
  };

  const trench = () => {
    const current = building();
    return current && current.kind === 'trench' && isOwn() && current.buildRemaining <= 0 ? current : null;
  };
  const stationed = () => {
    const current = cell();
    return current && trench() ? trenchOccupants(store.state, current).length : 0;
  };
  const foreignArmy = () => {
    const current = cell();
    return current && current.owner >= 0 ? store.live.population(current.owner) : 0;
  };

  const ownNeighbours = () => {
    const selected = tile();
    return selected ? ownNeighbourCount(store.state, selected, player()) : 0;
  };

  return (
    <Panel
      title={tile() ? `${tile()!.x}, ${tile()!.y}` : 'Territory'}
      kind={cell() ? terrainLabel(cell()!.terrain) : undefined}
      onClose={props.onClose}
    >
      <Show when={cell()} fallback={<div class="kit-empty">Nothing here</div>}>
        {current => (
          <>
            <div class="kit-row">
              <span
                class="hud-card-swatch"
                style={{
                  background:
                    current().owner >= 0 ? ownerCss(current().owner) : 'var(--street-border-hover)',
                }}
              />
              <span class="hud-card-sub">
                {current().owner >= 0 ? (owner()?.name ?? '') : 'Unclaimed'}
                {isOwn() ? ' · You' : ''}
              </span>
            </div>

            <Show when={building()}>
              {entry => (
                <div class="kit-col">
                  <div class="kit-row">
                    <strong class="hud-card-name">{buildingLabel(entry().kind)}</strong>
                    <span class="street-drawer-panel-kind">{buildingState(building() ?? entry())}</span>
                  </div>
                  <Show when={isOwn()}>
                    <div class="kit-row">
                      <Show when={canFire()}>
                        <button
                          type="button"
                          class="kit-button is-danger"
                          style={{
                            padding: '6px 16px',
                            display: 'inline-flex',
                            'align-items': 'center',
                            gap: '8px',
                            'font-weight': '700',
                          }}
                          onClick={startFire}
                        >
                          Fire Cannon  ·  {store.state.config.cannon.cost} Gold
                        </button>
                      </Show>
                    </div>
                    <Show when={ownPort()}>
                      {port => (
                        <div class="kit-col">
                          <span class="kit-note kit-num">
                            Boats at sea {boatsFrom(store.state, port().id)} / {portBoatLimit(store.state, port())}
                          </span>
                          <button type="button" class="kit-button" disabled={upgradeBlocker() !== null} onClick={upgrade}>
                            Upgrade port · {portUpgradeCost(store.state, port())} Gold
                          </button>
                          <Show when={hasUnlock(store.state.empires[player()]!, 'ship:battleship')}>
                            <button type="button" class="kit-button" disabled={port().shipBuild > 0} onClick={buildShip}>
                              {port().shipBuild > 0
                                ? `Building ship ${Math.ceil(port().shipBuild)}s`
                                : `Build battleship · ${store.state.config.ship.battleshipCost} Gold`}
                            </button>
                          </Show>
                        </div>
                      )}
                    </Show>
                    <Show
                      when={confirmDemolish()}
                      fallback={
                        <button type="button" class="kit-button is-danger" onClick={() => setConfirmDemolish(true)}>
                          Demolish
                        </button>
                      }
                    >
                      <div class="kit-col">
                        <span class="kit-note">Stays active 10s, then disappears. No refund.</span>
                        <div class="kit-row">
                          <button type="button" class="kit-button is-danger" onClick={demolish}>
                            Confirm demolish
                          </button>
                          <button type="button" class="kit-button is-ghost" onClick={() => setConfirmDemolish(false)}>
                            Cancel
                          </button>
                        </div>
                      </div>
                    </Show>
                  </Show>
                </div>
              )}
            </Show>

            <Show when={trench()}>
              <div class="kit-col">
                <span class="street-label">Trench</span>
                <Bar
                  label="Stationed"
                  ratio={stationed() / Math.max(1, store.state.config.trench.capacity)}
                  value={`${stationed()} / ${store.state.config.trench.capacity}`}
                  variant="accent"
                />
                <span class="kit-note">Select infantry, then click this trench to station them inside.</span>
              </div>
            </Show>

            <Show when={isForeign()}>
              <div class="kit-col">
                <span class="kit-note kit-num">Army size {foreignArmy()}</span>
              </div>
            </Show>

            <Show when={isOwn()}>
              <span class="kit-note">
                Pick a building, then click one of your tiles. Buildings need an empty tile around them. · {ownNeighbours()}/6
              </span>
            </Show>

          </>
        )}
      </Show>
    </Panel>
  );
};
