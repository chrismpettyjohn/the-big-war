import { removeShipsOf } from '../../ship/ship.service';
import { removeUnitsOf } from '../../unit/unit.service';
import type { GameState } from '../../state/state.types';
import { removeDemolishedBuildings } from './buildings.system';
import { refreshTileCounts } from '../../empire/empire.service';
import { dissolveDiplomacy, expireOffers } from '../../diplomacy/diplomacy.service';

export function stepHousekeeping(state: GameState): void {
  removeDemolishedBuildings(state);
  refreshTileCounts(state);
  eliminateDeadEmpires(state);
  expireOffers(state);
}

function eliminateDeadEmpires(state: GameState): void {
  for (const empire of state.empires) {
    if (!empire.alive) continue;
    if (empire.tileCount > 0) continue;
    empire.alive = false;
    empire.eliminatedAt = state.elapsed;
    empire.civilians = 0;
    empire.civilianBalance = 0;
    removeShipsOf(state, empire.id);
    removeUnitsOf(state, empire.id);
    dissolveDiplomacy(state, empire.id);
  }
}
