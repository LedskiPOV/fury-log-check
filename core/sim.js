// Builds a WoWSims request: APL v5 in a given set of gear, fight length and number of targets.
const ITEM = ['id', 'name', 'type', 'armorType', 'weaponType', 'handType', 'rangedWeaponType', 'qualityModifier', 'weaponSpeed', 'setName', 'setId', 'scalingOptions', 'itemEffects', 'limitCategory', 'unique', 'pseudoStats', 'classAllowlist', 'spellSchool', 'limitQuantity'];
const ENCHANT = ['effectId', 'name', 'type', 'enchantEffects', 'enchantType', 'extraTypes', 'weaponDamage', 'procKind', 'unitStats'];
const only = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
// Warcraft Logs lists gear in the game's slot order. The sim wants head, neck, shoulders, back, chest, wrists, hands...
const SLOTS = [0, 1, 2, 14, 4, 8, 9, 5, 6, 7, 10, 11, 12, 13, 15, 16, 17];

/** Gear from Warcraft Logs to [[item id, enchant id], ...] in the sim's slot order. */
export const packGear = g => SLOTS.map(i => [g?.[i]?.id || 0, g?.[i]?.permanentEnchant || 0]);

export class SimBook {
  constructor(base, db) { this.base = base; this.db = db; this.items = new Map(db.items.map(i => [i.id, i])); this.enchants = new Map(db.enchants.map(e => [e.effectId, e])); }
  name(id) { return this.items.get(id)?.name || null; }
  /** Null when the sim does not know the weapons, or they are not a dual-wield pair. */
  request(gear, seconds, targets, iterations = 400, reck = false) {
    const mh = this.items.get(gear[14]?.[0]), oh = this.items.get(gear[15]?.[0]);
    if (!mh || !oh || mh.handType === 4 || !oh.weaponSpeed) return null;
    const b = structuredClone(this.base), p = b.raid.parties[0].players[0], items = [], enchants = new Map(); let unknown = 0;
    // v5 leaves Recklessness off, since it is ready for only a few bosses a night. Who used it is compared with v5 using it.
    if (reck) for (const x of p.rotation.priorityList) if (x.action.groupReference?.groupName === 'Recklessness ON/OFF') delete x.hide;
    p.equipment.items = gear.map(([id, e]) => {
      const it = this.items.get(id); if (!it) { if (id) unknown++; return {}; }
      items.push(only(it, ITEM)); const en = this.enchants.get(e); if (en) enchants.set(e, only(en, ENCHANT));
      return en ? { id, enchant: e } : { id };
    });
    const c = p.consumables, used = new Set([c.flaskId, c.foodId, c.explosiveId, c.mhImbueId, c.ohImbueId, c.resourcePotId, ...c.potions, ...c.extraIds, ...c.elixirIds]);
    p.database = { items, enchants: [...enchants.values()], consumables: this.db.consumables.filter(x => used.has(x.id)), spellEffects: this.db.spellEffects, itemEffectRandPropPoints: this.db.itemEffectRandPropPoints };
    b.encounter.duration = seconds;
    b.encounter.targets = Array.from({ length: Math.max(1, Math.round(targets)) }, () => structuredClone(this.base.encounter.targets[0]));
    b.simOptions = { iterations, randomSeed: '12345' }; b.requestId = 'fury-log-check';
    return { request: b, unknown };
  }
}
