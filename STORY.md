# Train Battle RPG - Story & World Design

## The Legend of the Iron Rails

### Backstory

In the world of **Locomotia**, trains are not mere machines—they are living beings born from the essence of the ancient Rails of Power. Long ago, the legendary **Conductor Prime** discovered that certain railway tracks possessed mystical energy, and trains that traveled these rails gained consciousness and extraordinary abilities.

Over centuries, humans learned to bond with these sentient trains, becoming **Train Conductors**—trainers who raise, battle, and care for their train companions. The greatest Conductors are honored with **Rail Badges** and eventually challenge the **Elite Four Conductors** and the **Grand Station Master** for the title of **Champion Conductor**.

### Your Journey

You are **Alex** (player can choose name), a young aspiring Conductor from **Piston Town**, a small village built around an old steam depot. Your late grandfather was a legendary Conductor who traveled the world with his powerful train, **Old Iron**, a mystical steam locomotive said to have saved Locomotia from the Great Derailment decades ago.

On your 16th birthday, **Professor Cypress** (the region's train researcher) asks you to visit his laboratory. He's discovered three rare train eggs near the abandoned **Whistlestop Yards** and wants you to choose one as your first partner train. Little do you know, your childhood rival **Blake** is also being invited...

### The 8 Gym Leaders (Station Masters)

Each town has a **Station Master** who specializes in a specific train type and guards a Rail Badge:

1. **Piston Town** → *Starting town, no gym*
2. **Coal Harbor** (Port town) → **Captain Marina** - WATER/FREIGHT type - **Harbor Badge**
3. **Voltage City** (Modern metropolis) → **Engineer Spark** - ELECTRIC type - **Voltage Badge**
4. **Steamspring Village** (Historic town) → **Conductor Ember** - STEAM type - **Boiler Badge**
5. **Diesel Den** (Industrial city) → **Boss Torque** - DIESEL type - **Piston Badge**
6. **Maglev Heights** (Floating city) → **Sky Captain Aria** - MAGLEV type - **Levitation Badge**
7. **Ghost Rail Graveyard** → **Phantom Conductor Raven** - GHOST/FREIGHT type - **Specter Badge**
8. **Nuclear Station** (Research facility) → **Doctor Atom** - NUCLEAR type - **Fusion Badge**
9. **Monorail Mountaintop** → **Master Zen** - MONORAIL type - **Summit Badge**

### The 8 Major Locations

#### 1. **Piston Town**
*"Where Your Journey Begins"*
- Your hometown with cozy houses and a small depot
- Professor Cypress's Lab
- Mom's house where you live
- Old Iron Memorial (statue of grandpa's train)

#### 2. **Coal Harbor**
*"The Gateway Port"*
- Bustling seaside port with cargo trains
- First Gym (Water/Freight type)
- Train Ferry to cross the bay
- Fisherman NPCs who trade Water-type trains

#### 3. **Voltage City**
*"The City That Never Sleeps"*
- Bright lights, electric rails everywhere
- Second Gym (Electric type)
- Department Store with rare items
- Battle Arena for train tournaments

#### 4. **Steamspring Village**
*"Preserving History"*
- Old-fashioned town with vintage steam trains
- Third Gym (Steam type)
- Train Museum with fossils
- Hot springs where trains get healed

#### 5. **Diesel Den**
*"The Industrial Heart"*
- Grimy, industrial city with factories
- Fourth Gym (Diesel type)
- Train modification shop
- Underground fighting ring

#### 6. **Maglev Heights**
*"Touching the Sky"*
- Futuristic floating city on magnetic rails
- Fifth Gym (Maglev type)
- Orbital Railport where rare trains appear
- Skyline Observatory

#### 7. **Ghost Rail Graveyard**
*"Where Old Trains Rest"*
- Spooky abandoned railyard at night
- Sixth Gym (Ghost/Freight type)
- Rusted trains, phantom conductors
- Signal Spire with legendary train rumors

#### 8. **Nuclear Station**
*"The Power Core"*
- High-tech research facility
- Seventh Gym (Nuclear type)
- Turbine Powerhouse that must be protected
- Radioactive caves underneath

#### 9. **Monorail Mountaintop**
*"The Final Challenge"*
- Snowy mountain peak
- Eighth Gym (Monorail type)
- Summit Switchbacks - tough trainers before the Grand Terminus
- Champion's Station at summit

### Routes & Themed Zones

**Route 1**: Grassy plains connecting Piston Town to Coal Harbor
**Route 2**: Coastal railway along the ocean
**Route 3**: Voltage Valley - electric caves
**Whistlestop Forest**: Dense woods, bug-type trains
**Iron Mountain Range**: Rocky terrain, steel-type trains
**Sunset Desert**: Sandy dunes, fire/diesel trains
**Frozen Tundra**: Icy rails leading to Monorail Mountaintop
**Summit Switchbacks**: Multi-level cave system, toughest wild trains

### Key Characters

**Professor Cypress**: Train researcher, gives you your first train
**Mom**: Supportive mother who heals your trains at home
**Blake**: Your rival, cocky but talented, always one step ahead
**Team Steam Punk**: Villains trying to steal the legendary trains
  - **Boss Grease**: Leader obsessed with controlling all trains
  - **Cinder & Ash**: Goofy duo who keep failing
**Old Iron (Grandpa's Train)**: Legendary ghost-type steam train, appears at Graveyard
**The Elite Four**:
  - **Marshal Diesel**: Diesel specialist
  - **Conductor Luna**: Maglev/Psychic specialist
  - **Engineer Blaze**: Fire/Steam specialist
  - **Admiral Surge**: Electric/Water specialist
**Champion Rosa**: Current champion with all train types

### Starter Trains

Instead of starting with Steamini, you choose ONE of three special trains:

1. **Chuglet** (STEAM type)
   - Small copper steam engine
   - Evolves → **Steamaster** → **Locomotor Prime**

2. **Voltrail** (ELECTRIC type)
   - Sleek bullet train
   - Evolves → **Thunderrail** → **Lightning Express**

3. **Oilpup** (DIESEL type)
   - Sturdy freight engine
   - Evolves → **Dieseldog** → **Megaton Hauler**

### Main Story Arc

1. **Act 1**: Get first train, defeat first 3 gyms, learn about Team Steam Punk
2. **Act 2**: Team Steam Punk tries to steal legendary train from Ghost Graveyard
3. **Act 3**: Stop Team Steam Punk from destroying the Victory Road power plant
4. **Act 4**: Challenge Elite Four and become Champion
5. **Post-Game**: Catch legendary trains, battle frontier, complete Traindex (151 trains)

In Copper, Cinder and Ash can be challenged in the Diesel Den modification shop
after the Harbor, Voltage, and Boiler Badges. A win records the saved
`steamPunkAct1Complete` flag; a loss permits another attempt. After Act 1 and
the first five badges (Harbor, Voltage, Boiler, Piston, and Levitation), Boss
Grease and Cinder can also be challenged in the Ghost Rail Sanctuary
(`GhostSanctuary`) to stop their attempt to claim the ghost train's lantern and
rails; winning records the saved `steamPunkAct2Complete` flag while a loss
remains retryable. The power plant finale (Act 3) and the Elite Four sequence
are not yet playable in Copper. The older `js/` campaign has a separate version
of those later events.

### Legendary Trains

- **Old Iron**: Ghost/Steam legendary (Grandpa's train)
- **MagLord**: Pure Maglev legendary
- **Atomos**: Nuclear legendary
- **Railbird**: Flying/Passenger legendary (Articuno-like)
- **Thund-Rail**: Electric/Dragon legendary (Zapdos-like)
- **Infernal Express**: Fire/Steel legendary (Moltres-like)

---

This is the epic adventure awaiting you in **Train Battle RPG**! 🚂⚡
