// Item registry: the single source for names, prices, descriptions and effects.
// kind: ball | heal | status | revive | field | battle | key | evo
(function (CD) {
  'use strict';
  const I = {};
  function it(id, name, kind, price, desc, fx) { I[id] = { id, name, kind, price, desc, fx: fx || {} }; }
  it('trainball', 'TRAINBALL', 'ball', 200, 'A coupling sphere for catching wild trains.', { rate: 1 });
  it('greatball', 'EXPRESSBALL', 'ball', 600, 'A tighter coupling. Catches better than a TRAINBALL.', { rate: 1.5 });
  it('ultraball', 'FREIGHTBALL', 'ball', 1200, 'Heavy-duty coupling for strong wild trains.', { rate: 2 });
  it('heavycouple', 'HEAVY COUPLE', 'ball', 1800, 'Reinforced steel coupling for tough wild trains.', { rate: 2.5 });
  it('turbocouple', 'TURBO COUPLE', 'ball', 2800, 'High-speed pneumatic coupling with superior catch rate.', { rate: 3.5 });
  it('potion', 'POTION', 'heal', 300, 'Restores 20 HP to one train.', { hp: 20 });
  it('superpotion', 'SUPER POTION', 'heal', 700, 'Restores 50 HP to one train.', { hp: 50 });
  it('boilertonic', 'BOILER TONIC', 'heal', 1200, 'Restores 100 HP to one train.', { hp: 100 });
  it('steamelixir', 'STEAM ELIXIR', 'heal', 2000, 'Restores 200 HP to one train.', { hp: 200 });
  it('fulloverhaul', 'FULL OVERHAUL', 'heal', 3000, 'Fully restores HP and clears any status problem.', { full: true, cure: 'all' });
  it('antidote', 'DESCALER', 'status', 100, 'Cures a corroded (poisoned) train.', { cure: 'psn' });
  it('burnheal', 'COOLANT', 'status', 250, 'Cools an overheating (burned) train.', { cure: 'brn' });
  it('parlyzheal', 'RESET FUSE', 'status', 200, 'Fixes a shorted-out (paralyzed) train.', { cure: 'par' });
  it('awakening', 'WAKE BELL', 'status', 250, 'Rouses an idling (sleeping) train.', { cure: 'slp' });
  it('fullheal', 'FULL SERVICE', 'status', 600, 'Cures any status problem.', { cure: 'all' });
  it('revive', 'JUMP START', 'revive', 1500, 'Restarts a stalled train with half its HP.', { revive: 0.5 });
  it('maxjumpstart', 'MAX JUMP START', 'revive', 4000, 'Restarts a stalled train with all of its HP.', { revive: 1 });
  it('repel', 'TRACK HORN', 'field', 350, 'Keeps weak wild trains away for 100 steps.', { repel: 100 });
  it('superhorn', 'SUPER HORN', 'field', 500, 'Keeps weak wild trains away for 200 steps.', { repel: 200 });
  it('maxhorn', 'MAX HORN', 'field', 700, 'Keeps weak wild trains away for 250 steps.', { repel: 250 });
  it('escape', 'ESCAPE TICKET', 'field', 550, 'Returns you to the last depot you visited.', { escape: true });
  it('torqueboost', 'TORQUE BOOST', 'battle', 500, 'Raises ATTACK of the active train during battle.', { stat: 'atk', stages: 1 });
  it('armorplate', 'ARMOR PLATE', 'battle', 550, 'Raises DEFENSE of the active train during battle.', { stat: 'def', stages: 1 });
  it('turbovalve', 'TURBO VALVE', 'battle', 350, 'Raises SPEED of the active train during battle.', { stat: 'spd', stages: 1 });
  it('boilerboost', 'BOILER BOOST', 'battle', 350, 'Raises SPECIAL of the active train during battle.', { stat: 'spc', stages: 1 });
  it('signalscope', 'SIGNAL SCOPE', 'battle', 950, 'Raises ACCURACY of the active train during battle.', { stat: 'acc', stages: 1 });
  it('thunderstone', 'SPARK COIL', 'evo', 2100, 'Makes certain electric trains evolve.', {});
  it('boilercore', 'BOILER CORE', 'evo', 2100, 'Makes certain steam trains evolve.', {});
  it('fluxmagnet', 'FLUX MAGNET', 'evo', 2100, 'Makes certain maglev trains evolve.', {});
  it('turbocell', 'TURBO CELL', 'evo', 2100, 'Makes certain diesel trains evolve.', {});
  it('beamprism', 'BEAM PRISM', 'evo', 2100, 'Makes certain monorail trains evolve.', {});
  it('mapcase', 'RAIL MAP', 'key', 0, 'A map of the Locomotia rail network.', {});
  it('pass', 'CONDUCTOR PASS', 'key', 0, 'Proof that you are a registered Conductor.', {});
  CD.items = { I, get: id => I[id], name: id => (I[id] ? I[id].name : id.toUpperCase()) };
})(window.CD);
