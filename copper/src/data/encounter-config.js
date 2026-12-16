// Encounter balancing configuration for Locomotia
// This file defines tiered encounter tables aligned with badge progression
// and trainer party scaling. Designers can adjust values here without
// touching battle logic code.

(function (CD) {
  'use strict';

  // Badge progression for Locomotia
  // Each badge tier has specific level ranges and encounter themes
  const BADGE_TIERS = {
    TIER_1: { name: 'TIER_1', minLevel: 2, maxLevel: 5, badge: null },
    TIER_2: { name: 'TIER_2', minLevel: 6, maxLevel: 10, badge: 'harbor' },
    TIER_3: { name: 'TIER_3', minLevel: 11, maxLevel: 15, badge: 'voltage' },
    TIER_4: { name: 'TIER_4', minLevel: 16, maxLevel: 20, badge: 'cinder' },
    TIER_5: { name: 'TIER_5', minLevel: 21, maxLevel: 25, badge: 'breeze' },
    TIER_6: { name: 'TIER_6', minLevel: 26, maxLevel: 30, badge: 'magnetic' },
    TIER_7: { name: 'TIER_7', minLevel: 31, maxLevel: 35, badge: 'aquamarine' },
    TIER_8: { name: 'TIER_8', minLevel: 36, maxLevel: 40, badge: 'emerald' },
    TIER_9: { name: 'TIER_9', minLevel: 41, maxLevel: 45, badge: 'sky' },
    TIER_10: { name: 'TIER_10', minLevel: 46, maxLevel: 50, badge: 'core' },
  };

  // Species to use in encounter tables (referenced by species.js IDs)
  // Each type has a curated list of appropriate species
  const ENCOUNTER_TABLES = {
    // Opening route - common trackies and field trains
    ROUTE_1_GRASS: [
      { species: 10, minLevel: 2, maxLevel: 4, weight: 32 }, // TRACKIE (Passenger)
      { species: 58, minLevel: 2, maxLevel: 4, weight: 28 }, // COMMUTOT (Passenger)
      { species: 13, minLevel: 3, maxLevel: 5, weight: 18 }, // CARGOAT (Freight)
      { species: 28, minLevel: 3, maxLevel: 4, weight: 10 }, // DYNAMINI (Electric)
      { species: 22, minLevel: 3, maxLevel: 4, weight: 7 }, // SPROUTCAR (Passenger)
      { species: 132, minLevel: 3, maxLevel: 4, weight: 5 }, // WHISTLE (Steam)
    ],

    // Harbor yard - cargo trains and yard workers
    COAL_HARBOR_YARD: [
      { species: 43, minLevel: 5, maxLevel: 8, weight: 24 }, // PEBBLEWAY (Freight)
      { species: 52, minLevel: 6, maxLevel: 8, weight: 18 }, // TINYTANK (Freight)
      { species: 25, minLevel: 5, maxLevel: 7, weight: 18 }, // TOXICAR (Nuclear)
      { species: 16, minLevel: 5, maxLevel: 7, weight: 14 }, // PONTOON (Freight)
      { species: 141, minLevel: 5, maxLevel: 7, weight: 10 }, // STEELWHEEL (Freight)
      { species: 40, minLevel: 6, maxLevel: 8, weight: 8 }, // SPOOKCAR (Freight/Maglev)
      { species: 78, minLevel: 7, maxLevel: 8, weight: 5 }, // COALBURNER (Steam)
      { species: 34, minLevel: 6, maxLevel: 7, weight: 3 }, // BRAWLCAR (Diesel)
    ],

    // Route 2 - Coastal Line (between Coal Harbor and Voltage City)
    ROUTE_2_COASTAL: [
      { species: 87, minLevel: 8, maxLevel: 11, weight: 14 }, // SCHOOLBUS (Passenger)
      { species: 91, minLevel: 9, maxLevel: 12, weight: 13 }, // TRAMSIT (Electric/Passenger)
      { species: 97, minLevel: 9, maxLevel: 12, weight: 12 }, // UNITRAIN (Passenger)
      { species: 80, minLevel: 8, maxLevel: 11, weight: 11 }, // GRAINERY (Freight)
      { species: 117, minLevel: 9, maxLevel: 12, weight: 11 }, // BRANCHWAY (Passenger)
      { species: 107, minLevel: 9, maxLevel: 12, weight: 10 }, // CLASSIQUE (Passenger)
      { species: 115, minLevel: 9, maxLevel: 12, weight: 9 }, // SIDETRACK (Diesel)
      { species: 99, minLevel: 10, maxLevel: 12, weight: 8 }, // VERSATILE (Passenger)
      { species: 86, minLevel: 10, maxLevel: 12, weight: 5 }, // HOSPITRAIN (Passenger)
      { species: 70, minLevel: 11, maxLevel: 12, weight: 4 }, // MARINETRAIN (Freight/Monorail)
      { species: 75, minLevel: 10, maxLevel: 12, weight: 3 }, // EUROSTEAM (Steam/Passenger)
    ],

    // Route 3 - Voltage Valley (beyond Voltage City)
    ROUTE_3_VOLTAGE_VALLEY: [
      { species: 136, minLevel: 14, maxLevel: 17, weight: 14 }, // TELEGRAF (Electric)
      { species: 125, minLevel: 14, maxLevel: 17, weight: 13 }, // SIGNALER (Electric)
      { species: 129, minLevel: 15, maxLevel: 18, weight: 12 }, // TICKETRON (Electric)
      { species: 71, minLevel: 15, maxLevel: 18, weight: 11 }, // BULLETER (Electric)
      { species: 134, minLevel: 15, maxLevel: 18, weight: 10 }, // LAMPLIGHT (Electric)
      { species: 89, minLevel: 15, maxLevel: 18, weight: 9 }, // POLICAR (Electric)
      { species: 98, minLevel: 15, maxLevel: 18, weight: 8 }, // OMNIBUS (Passenger/Electric)
      { species: 103, minLevel: 16, maxLevel: 18, weight: 7 }, // MODERNIA (Electric)
      { species: 113, minLevel: 16, maxLevel: 18, weight: 6 }, // JUNCTION (Electric/Freight)
      { species: 122, minLevel: 16, maxLevel: 18, weight: 5 }, // CONDUCTOR (Passenger)
      { species: 4, minLevel: 14, maxLevel: 16, weight: 5 }, // SPARKART (Electric)
    ],

    // Route 4 - Whistlestop Way (approaching Steamspring Village)
    ROUTE_4_WHISTLESTOP: [
      { species: 19, minLevel: 18, maxLevel: 21, weight: 14 }, // EMBERN (Steam)
      { species: 81, minLevel: 18, maxLevel: 21, weight: 13 }, // LUMBERYARD (Freight/Passenger)
      { species: 101, minLevel: 19, maxLevel: 22, weight: 12 }, // HERITAGER (Steam)
      { species: 95, minLevel: 19, maxLevel: 22, weight: 11 }, // DUALRAIL (Passenger)
      { species: 123, minLevel: 19, maxLevel: 22, weight: 10 }, // ENGINEAR (Steam)
      { species: 128, minLevel: 19, maxLevel: 22, weight: 9 }, // PORTERWAY (Freight/Passenger)
      { species: 88, minLevel: 20, maxLevel: 22, weight: 8 }, // FIRETRUCK (Steam/Diesel)
      { species: 73, minLevel: 20, maxLevel: 22, weight: 7 }, // ORIENTALIST (Passenger)
      { species: 76, minLevel: 20, maxLevel: 22, weight: 6 }, // AMTRACTION (Diesel/Passenger)
      { species: 85, minLevel: 20, maxLevel: 22, weight: 5 }, // PEACELINER (Passenger/Monorail)
      { species: 1, minLevel: 18, maxLevel: 20, weight: 5 }, // STEAMINI (Steam)
    ],

    // Route 5 - Iron Mountain (between Diesel Den and Maglev Heights)
    ROUTE_5_IRON_MOUNTAIN: [
      { species: 82, minLevel: 24, maxLevel: 27, weight: 13 }, // IRONCROSS (Freight)
      { species: 84, minLevel: 24, maxLevel: 27, weight: 12 }, // ARMORDILLO (Freight/Diesel)
      { species: 105, minLevel: 24, maxLevel: 27, weight: 12 }, // PIONEAR (Diesel)
      { species: 114, minLevel: 25, maxLevel: 28, weight: 11 }, // SWITCHBACK (Monorail/Diesel)
      { species: 93, minLevel: 25, maxLevel: 28, weight: 10 }, // FUNICULAR (Monorail/Freight)
      { species: 120, minLevel: 25, maxLevel: 28, weight: 9 }, // RAILYARD (Freight)
      { species: 124, minLevel: 25, maxLevel: 28, weight: 9 }, // BRAKEMAN (Freight)
      { species: 77, minLevel: 26, maxLevel: 28, weight: 7 }, // CARGOPLEX (Freight)
      { species: 83, minLevel: 26, maxLevel: 28, weight: 7 }, // GOLDRUSHER (Freight/Maglev)
      { species: 31, minLevel: 24, maxLevel: 26, weight: 5 }, // LEVITOT (Maglev)
      { species: 7, minLevel: 24, maxLevel: 26, weight: 5 }, // DIESLING (Diesel)
    ],

    // Route 6 - The Old Siding (between Maglev Heights and Ghost Rail Graveyard)
    ROUTE_6_OLD_SIDING: [
      { species: 49, minLevel: 30, maxLevel: 33, weight: 13 }, // SHADOWLINE (Diesel)
      { species: 119, minLevel: 30, maxLevel: 33, weight: 12 }, // LOOPBACK (Maglev)
      { species: 100, minLevel: 30, maxLevel: 33, weight: 11 }, // TRANSFORMOTIVE (Maglev/Passenger)
      { species: 121, minLevel: 31, maxLevel: 34, weight: 10 }, // STATIONMASTER (Passenger/Maglev)
      { species: 112, minLevel: 31, maxLevel: 34, weight: 10 }, // TERMINUS (Freight/Maglev)
      { species: 131, minLevel: 31, maxLevel: 34, weight: 9 }, // HOROLOGIUM (Maglev)
      { species: 139, minLevel: 31, maxLevel: 34, weight: 9 }, // SATELLINK (Maglev)
      { species: 61, minLevel: 32, maxLevel: 34, weight: 7 }, // CHRONOCART (Maglev)
      { species: 62, minLevel: 32, maxLevel: 34, weight: 7 }, // SPATIALWAY (Maglev)
      { species: 67, minLevel: 32, maxLevel: 34, weight: 6 }, // HYPERLOOP (Maglev/Electric)
      { species: 69, minLevel: 32, maxLevel: 34, weight: 6 }, // AEROPRESS (Maglev/Passenger)
    ],

    // Route 7 - Sunset Desert (between Ghost Rail Graveyard and Nuclear Station)
    ROUTE_7_SUNSET_DESERT: [
      { species: 46, minLevel: 36, maxLevel: 39, weight: 14 }, // WYRMCAR (Nuclear)
      { species: 79, minLevel: 36, maxLevel: 39, weight: 13 }, // OILSLICK (Diesel/Nuclear)
      { species: 65, minLevel: 37, maxLevel: 40, weight: 12 }, // NUCLEON (Nuclear)
      { species: 66, minLevel: 37, maxLevel: 40, weight: 11 }, // FUSIONEER (Nuclear/Steam)
      { species: 68, minLevel: 37, maxLevel: 40, weight: 11 }, // SUBWAYVERN (Nuclear/Diesel)
      { species: 64, minLevel: 38, maxLevel: 40, weight: 10 }, // QUANTUMLINE (Maglev/Nuclear)
      { species: 63, minLevel: 38, maxLevel: 40, weight: 9 }, // GRAVITRAK (Maglev/Freight)
      { species: 149, minLevel: 38, maxLevel: 40, weight: 8 }, // MYTHRILWAY (Maglev/Nuclear)
      { species: 150, minLevel: 39, maxLevel: 40, weight: 6 }, // ADAMANTRAIN (Freight/Nuclear)
      { species: 151, minLevel: 39, maxLevel: 40, weight: 6 }, // MEGALOCOMOTIVE (Steam/Nuclear)
    ],

    // Route 8 - Frozen Tundra (between Nuclear Station and Monorail Mountaintop)
    ROUTE_8_FROZEN_TUNDRA: [
      { species: 37, minLevel: 42, maxLevel: 45, weight: 12 }, // CHILLDREN (Monorail)
      { species: 55, minLevel: 42, maxLevel: 45, weight: 12 }, // TWINKLEWAY (Monorail)
      { species: 92, minLevel: 42, maxLevel: 46, weight: 11 }, // CABLEWAY (Monorail)
      { species: 94, minLevel: 43, maxLevel: 46, weight: 11 }, // MONORIDER (Monorail)
      { species: 90, minLevel: 43, maxLevel: 46, weight: 10 }, // AMBULANCHE (Passenger/Monorail)
      { species: 74, minLevel: 44, maxLevel: 47, weight: 10 }, // TRANSIBERIAN (Diesel/Monorail)
      { species: 111, minLevel: 44, maxLevel: 47, weight: 9 }, // PRIMERIDIAN (Monorail)
      { species: 144, minLevel: 44, maxLevel: 47, weight: 8 }, // SILVERSTREAM (Monorail)
      { species: 110, minLevel: 45, maxLevel: 48, weight: 7 }, // EXCELSIOR (Maglev/Monorail)
      { species: 148, minLevel: 46, maxLevel: 48, weight: 5 }, // CRYSTALLINE (Monorail/Maglev)
      { species: 147, minLevel: 46, maxLevel: 48, weight: 5 }, // DIAMONDEXPRESS (Monorail/Nuclear)
    ],

    // Route 5-10: Mix of types as player explores
    MID_GAME_GRASS: [
      { species: 59, minLevel: 11, maxLevel: 13, weight: 25 }, // ROUTINER (Passenger)
      { species: 66, minLevel: 11, maxLevel: 13, weight: 20 }, // FUSIONEER (Nuclear/Steam)
      { species: 69, minLevel: 12, maxLevel: 14, weight: 18 }, // AEROPRESS (Maglev/Passenger)
      { species: 72, minLevel: 12, maxLevel: 14, weight: 15 }, // SHINKANSTRIKE (Electric/Maglev)
      { species: 92, minLevel: 13, maxLevel: 15, weight: 12 }, // CABLEWAY (Monorail)
      { species: 129, minLevel: 13, maxLevel: 15, weight: 10 }, // TICKETRON (Electric)
    ],

    // Mountain routes - rocky terrain species
    MOUNTAIN_TRAILS: [
      { species: 54, minLevel: 18, maxLevel: 20, weight: 25 }, // WARFORTRESS (Freight/Diesel)
      { species: 74, minLevel: 18, maxLevel: 20, weight: 20 }, // TRANSIBERIAN (Diesel/Monorail)
      { species: 95, minLevel: 19, maxLevel: 21, weight: 18 }, // DUALRAIL (Passenger)
      { species: 116, minLevel: 19, maxLevel: 21, weight: 15 }, // MAINLINER (Diesel/Passenger)
      { species: 128, minLevel: 20, maxLevel: 22, weight: 12 }, // PORTERWAY (Freight/Passenger)
      { species: 134, minLevel: 20, maxLevel: 22, weight: 10 }, // LAMPLIGHT (Electric)
    ],

    // Cave dungeons - dark/rock/ground species
    CAVE_DUNGEONS: [
      { species: 74, minLevel: 22, maxLevel: 24, weight: 30 }, // TRANSIBERIAN (Diesel/Monorail)
      { species: 95, minLevel: 23, maxLevel: 25, weight: 25 }, // DUALRAIL (Passenger)
      { species: 83, minLevel: 23, maxLevel: 25, weight: 20 }, // GOLDRUSHER (Freight/Maglev)
      { species: 133, minLevel: 24, maxLevel: 26, weight: 15 }, // BELLRINGER (Steam/Monorail)
      { species: 143, minLevel: 25, maxLevel: 27, weight: 10 }, // BRONZEBOLT (Freight/Diesel)
    ],

    // Late game routes - powerful species
    LATE_GAME: [
      { species: 54, minLevel: 35, maxLevel: 37, weight: 25 }, // WARFORTRESS (Freight/Diesel)
      { species: 134, minLevel: 36, maxLevel: 38, weight: 20 }, // LAMPLIGHT (Electric)
      { species: 143, minLevel: 35, maxLevel: 37, weight: 18 }, // BRONZEBOLT (Freight/Diesel)
      { species: 150, minLevel: 40, maxLevel: 42, weight: 12 }, // ADAMANTRAIN (Freight/Nuclear)
      { species: 146, minLevel: 45, maxLevel: 47, weight: 8 }, // PLATINUMLINE (Monorail/Maglev)
    ],

    // Dedicated biome tables for the 11 outdoor special areas
    VOLTAGE_VALLEY: [
      { species: 125, minLevel: 17, maxLevel: 20, weight: 20 }, // SIGNALER (Electric)
      { species: 134, minLevel: 17, maxLevel: 20, weight: 18 }, // LAMPLIGHT (Electric)
      { species: 136, minLevel: 18, maxLevel: 21, weight: 16 }, // TELEGRAF (Electric)
      { species: 59, minLevel: 17, maxLevel: 20, weight: 16 }, // ROUTINER (Passenger)
      { species: 129, minLevel: 18, maxLevel: 21, weight: 14 }, // TICKETRON (Electric)
      { species: 72, minLevel: 19, maxLevel: 21, weight: 10 }, // SHINKANSTRIKE (Electric/Maglev)
      { species: 29, minLevel: 19, maxLevel: 21, weight: 6 }, // AMPEROAD (Electric)
    ],

    WHISTLESTOP_FOREST: [
      { species: 81, minLevel: 20, maxLevel: 23, weight: 22 }, // LUMBERYARD (Freight/Passenger)
      { species: 19, minLevel: 20, maxLevel: 23, weight: 18 }, // EMBERN (Steam)
      { species: 23, minLevel: 21, maxLevel: 24, weight: 16 }, // VINEYARD (Passenger)
      { species: 101, minLevel: 21, maxLevel: 24, weight: 16 }, // HERITAGER (Steam)
      { species: 128, minLevel: 21, maxLevel: 24, weight: 14 }, // PORTERWAY (Freight/Passenger)
      { species: 132, minLevel: 20, maxLevel: 23, weight: 8 }, // WHISTLE (Steam)
      { species: 116, minLevel: 22, maxLevel: 24, weight: 6 }, // MAINLINER (Diesel/Passenger)
    ],

    HOT_SPRINGS: [
      { species: 123, minLevel: 22, maxLevel: 25, weight: 22 }, // ENGINEAR (Steam)
      { species: 88, minLevel: 22, maxLevel: 25, weight: 20 }, // FIRETRUCK (Steam/Diesel)
      { species: 78, minLevel: 23, maxLevel: 26, weight: 18 }, // COALBURNER (Steam)
      { species: 75, minLevel: 23, maxLevel: 26, weight: 16 }, // EUROSTEAM (Steam/Passenger)
      { species: 20, minLevel: 24, maxLevel: 26, weight: 14 }, // BLAZELINE (Steam)
      { species: 86, minLevel: 23, maxLevel: 25, weight: 10 }, // HOSPITRAIN (Passenger)
    ],

    IRON_MOUNTAIN_RANGE: [
      { species: 44, minLevel: 27, maxLevel: 30, weight: 22 }, // BOULDROAD (Freight/Diesel)
      { species: 82, minLevel: 27, maxLevel: 30, weight: 20 }, // IRONCROSS (Freight)
      { species: 114, minLevel: 28, maxLevel: 31, weight: 18 }, // SWITCHBACK (Monorail/Diesel)
      { species: 54, minLevel: 28, maxLevel: 31, weight: 16 }, // WARFORTRESS (Freight/Diesel)
      { species: 143, minLevel: 28, maxLevel: 31, weight: 14 }, // BRONZEBOLT (Freight/Diesel)
      { species: 93, minLevel: 29, maxLevel: 31, weight: 10 }, // FUNICULAR (Monorail/Freight)
    ],

    ORBITAL_RAILPORT: [
      { species: 32, minLevel: 31, maxLevel: 34, weight: 22 }, // MAGLINE (Maglev)
      { species: 69, minLevel: 31, maxLevel: 34, weight: 20 }, // AEROPRESS (Maglev/Passenger)
      { species: 103, minLevel: 32, maxLevel: 35, weight: 18 }, // MODERNIA (Electric)
      { species: 139, minLevel: 32, maxLevel: 35, weight: 16 }, // SATELLINK (Maglev)
      { species: 67, minLevel: 33, maxLevel: 35, weight: 14 }, // HYPERLOOP (Maglev/Electric)
      { species: 110, minLevel: 33, maxLevel: 35, weight: 10 }, // EXCELSIOR (Maglev/Monorail)
    ],

    SIGNAL_SPIRE: [
      { species: 41, minLevel: 35, maxLevel: 38, weight: 22 }, // PHANTOMOTIVE (Steam/Maglev)
      { species: 50, minLevel: 35, maxLevel: 38, weight: 20 }, // ECLIPSER (Diesel/Maglev)
      { species: 42, minLevel: 36, maxLevel: 39, weight: 18 }, // SPECTRAILER (Freight/Maglev)
      { species: 131, minLevel: 36, maxLevel: 39, weight: 16 }, // HOROLOGIUM (Maglev)
      { species: 14, minLevel: 36, maxLevel: 39, weight: 14 }, // FREIGHTMARE (Freight)
      { species: 135, minLevel: 37, maxLevel: 39, weight: 10 }, // SEMAFOR (Electric/Passenger)
    ],

    SUNSET_DESERT: [
      { species: 20, minLevel: 39, maxLevel: 42, weight: 20 }, // BLAZELINE (Steam)
      { species: 84, minLevel: 39, maxLevel: 42, weight: 20 }, // ARMORDILLO (Freight/Diesel)
      { species: 26, minLevel: 40, maxLevel: 43, weight: 18 }, // NOXITRAIN (Nuclear)
      { species: 79, minLevel: 40, maxLevel: 43, weight: 16 }, // OILSLICK (Diesel/Nuclear)
      { species: 68, minLevel: 41, maxLevel: 43, weight: 14 }, // SUBWAYVERN (Nuclear/Diesel)
      { species: 150, minLevel: 41, maxLevel: 43, weight: 12 }, // ADAMANTRAIN (Freight/Nuclear)
    ],

    TURBINE_POWERHOUSE: [
      { species: 106, minLevel: 42, maxLevel: 45, weight: 20 }, // INNOVATOR (Diesel/Electric)
      { species: 65, minLevel: 42, maxLevel: 45, weight: 20 }, // NUCLEON (Nuclear)
      { species: 66, minLevel: 43, maxLevel: 46, weight: 18 }, // FUSIONEER (Nuclear/Steam)
      { species: 64, minLevel: 43, maxLevel: 46, weight: 16 }, // QUANTUMLINE (Maglev/Nuclear)
      { species: 138, minLevel: 44, maxLevel: 46, weight: 14 }, // CELLULAR (Electric/Nuclear)
      { species: 30, minLevel: 44, maxLevel: 46, weight: 12 }, // MEGAWATTAGE (Electric/Nuclear)
    ],

    RADIOACTIVE_CAVES: [
      { species: 83, minLevel: 43, maxLevel: 46, weight: 22 }, // GOLDRUSHER (Freight/Maglev)
      { species: 133, minLevel: 43, maxLevel: 46, weight: 20 }, // BELLRINGER (Steam/Monorail)
      { species: 47, minLevel: 44, maxLevel: 47, weight: 18 }, // DRACOTRACK (Nuclear/Maglev)
      { species: 143, minLevel: 44, maxLevel: 47, weight: 16 }, // BRONZEBOLT (Freight/Diesel)
      { species: 27, minLevel: 45, maxLevel: 47, weight: 14 }, // HAZTRAK (Nuclear/Diesel)
      { species: 149, minLevel: 45, maxLevel: 47, weight: 10 }, // MYTHRILWAY (Maglev/Nuclear)
    ],

    FROZEN_TUNDRA: [
      { species: 38, minLevel: 45, maxLevel: 48, weight: 22 }, // FROSTLINE (Monorail/Maglev)
      { species: 74, minLevel: 45, maxLevel: 48, weight: 20 }, // TRANSIBERIAN (Diesel/Monorail)
      { species: 90, minLevel: 46, maxLevel: 49, weight: 18 }, // AMBULANCHE (Passenger/Monorail)
      { species: 146, minLevel: 46, maxLevel: 49, weight: 16 }, // PLATINUMLINE (Monorail/Maglev)
      { species: 144, minLevel: 47, maxLevel: 49, weight: 14 }, // SILVERSTREAM (Monorail)
      { species: 39, minLevel: 47, maxLevel: 49, weight: 10 }, // GLACIATOR (Monorail/Freight)
    ],

    SUMMIT_SWITCHBACKS: [
      { species: 83, minLevel: 49, maxLevel: 52, weight: 20 }, // GOLDRUSHER (Freight/Maglev)
      { species: 133, minLevel: 49, maxLevel: 52, weight: 20 }, // BELLRINGER (Steam/Monorail)
      { species: 148, minLevel: 50, maxLevel: 53, weight: 18 }, // CRYSTALLINE (Monorail/Maglev)
      { species: 147, minLevel: 50, maxLevel: 53, weight: 16 }, // DIAMONDEXPRESS (Monorail/Nuclear)
      { species: 146, minLevel: 51, maxLevel: 53, weight: 14 }, // PLATINUMLINE (Monorail/Maglev)
      { species: 39, minLevel: 51, maxLevel: 53, weight: 12 }, // GLACIATOR (Monorail/Freight)
    ],

    // Grand Terminus and Champion - top-tier species
    GRAND_TERMINUS: [
      { species: 150, minLevel: 55, maxLevel: 57, weight: 20 }, // ADAMANTRAIN (Freight/Nuclear)
      { species: 151, minLevel: 56, maxLevel: 58, weight: 20 }, // MEGALOCOMOTIVE (Steam/Nuclear)
      { species: 148, minLevel: 55, maxLevel: 57, weight: 18 }, // CRYSTALLINE (Monorail/Maglev)
      { species: 149, minLevel: 58, maxLevel: 60, weight: 15 }, // MYTHRILWAY (Maglev/Nuclear)
      { species: 130, minLevel: 57, maxLevel: 59, weight: 12 }, // SCHEDULAR (Electric/Maglev)
      { species: 142, minLevel: 56, maxLevel: 58, weight: 10 }, // IRONCOUPLER (Freight)
      { species: 144, minLevel: 58, maxLevel: 60, weight: 5 }, // SILVERSTREAM (Monorail)
    ],
  };

  // Trainer classes with their themed party types
  const TRAINER_CLASSES = {
    YOUNGSTER: {
      theme: 'Beginner trainers with basic starter trains',
      prizeBase: 16,
      partySize: 2,
      typeBias: 'passenger',
    },
    LASS: {
      theme: 'Trainers focused on fast, agile trains',
      prizeBase: 18,
      partySize: 2,
      typeBias: 'passenger/electric',
    },
    RAIL_FAN: {
      theme: 'Eclectic parties showcasing rare or interesting trains',
      prizeBase: 12,
      partySize: 3,
      typeBias: 'mixed',
    },
    DECKHAND: {
      theme: 'Freight train crew members',
      prizeBase: 30,
      partySize: 2,
      typeBias: 'freight/diesel',
    },
    DOCKHAND: {
      theme: 'Harbor workers with heavy-haul trains',
      prizeBase: 30,
      partySize: 2,
      typeBias: 'freight/diesel',
    },
    STATIONMASTER: {
      theme: 'Gym leaders with elite, well-trained parties',
      prizeBase: 100,
      partySize: 3,
      typeBias: 'freight/diesel',
    },
    COORDINATOR: {
      theme: 'Showcase trainers with beautiful, well-trained trains',
      prizeBase: 50,
      partySize: 3,
      typeBias: 'mixed/beauty',
    },
    SCIENTIST: {
      theme: 'Researchers with experimental or rare trains',
      prizeBase: 60,
      partySize: 3,
      typeBias: 'psychic/electric',
    },
    LEADER: {
      theme: 'Elite trainers with highly evolved trains',
      prizeBase: 150,
      partySize: 3,
      typeBias: 'mixed/ultimate',
    },
  };

  // Prize scaling factor: base prize multiplied by (1 + badgeTier * scaling)
  const PRIZE_SCALING = {
    scalePerBadge: 1.25,
    minPrize: 10,
    maxPrize: 500,
  };

  // Encounter rate per step (out of 256) by environment type
  const ENCOUNTER_RATES = {
    grass: 26, // Standard tall grass
    road: 18, // Clear roads
    cave: 22, // Caves with some light
    darkCave: 30, // Pitch-black caves
    water: 10, // Surfing encounters
    yard: 30, // Yard/siding areas
    building: 0, // No wild encounters
  };

  // Map encounter assignments - each map points to one or more encounter tables
  const MAP_ENCOUNTERS = {
    // Route 1 - Opening route, Tier 1
    'Route1': {
      grass: {
        table: ENCOUNTER_TABLES.ROUTE_1_GRASS,
        rate: 26,
      },
    },

    // Coal Harbor yard - Tier 1/2 transition
    'CoalHarbor': {
      yard: {
        table: ENCOUNTER_TABLES.COAL_HARBOR_YARD,
        rate: 30,
      },
    },

    // Dedicated reachable route tables
    'Route2': {
      grass: {
        table: ENCOUNTER_TABLES.ROUTE_2_COASTAL,
        rate: 26,
      },
    },

    'Route3': {
      grass: {
        table: ENCOUNTER_TABLES.ROUTE_3_VOLTAGE_VALLEY,
        rate: 26,
      },
    },

    'Route4': {
      grass: {
        table: ENCOUNTER_TABLES.ROUTE_4_WHISTLESTOP,
        rate: 26,
      },
    },

    'Route5': {
      grass: {
        table: ENCOUNTER_TABLES.ROUTE_5_IRON_MOUNTAIN,
        rate: 26,
      },
    },

    'Route6': {
      grass: {
        table: ENCOUNTER_TABLES.ROUTE_6_OLD_SIDING,
        rate: 28,
      },
    },

    'Route7': {
      grass: {
        table: ENCOUNTER_TABLES.ROUTE_7_SUNSET_DESERT,
        rate: 28,
      },
    },

    'Route8': {
      grass: {
        table: ENCOUNTER_TABLES.ROUTE_8_FROZEN_TUNDRA,
        rate: 30,
      },
    },

    'Route10': {
      grass: {
        table: ENCOUNTER_TABLES.LATE_GAME,
        rate: 26,
      },
    },

    'MysteryCave': {
      cave: {
        table: ENCOUNTER_TABLES.CAVE_DUNGEONS,
        rate: 22,
      },
    },

    'VoltageValley': {
      grass: {
        table: ENCOUNTER_TABLES.VOLTAGE_VALLEY,
        rate: 26,
      },
    },

    'WhistlestopForest': {
      grass: {
        table: ENCOUNTER_TABLES.WHISTLESTOP_FOREST,
        rate: 26,
      },
    },

    'HotSprings': {
      grass: {
        table: ENCOUNTER_TABLES.HOT_SPRINGS,
        rate: 26,
      },
    },

    'IronMountainRange': {
      grass: {
        table: ENCOUNTER_TABLES.IRON_MOUNTAIN_RANGE,
        rate: 26,
      },
    },

    'OrbitalRailport': {
      grass: {
        table: ENCOUNTER_TABLES.ORBITAL_RAILPORT,
        rate: 28,
      },
    },

    'SignalSpire': {
      grass: {
        table: ENCOUNTER_TABLES.SIGNAL_SPIRE,
        rate: 28,
      },
    },

    'SunsetDesert': {
      grass: {
        table: ENCOUNTER_TABLES.SUNSET_DESERT,
        rate: 28,
      },
    },

    'TurbinePowerhouse': {
      grass: {
        table: ENCOUNTER_TABLES.TURBINE_POWERHOUSE,
        rate: 28,
      },
    },

    'RadioactiveCaves': {
      cave: {
        table: ENCOUNTER_TABLES.RADIOACTIVE_CAVES,
        rate: 26,
      },
    },

    'FrozenTundra': {
      grass: {
        table: ENCOUNTER_TABLES.FROZEN_TUNDRA,
        rate: 30,
      },
    },

    'SummitSwitchbacks': {
      darkCave: {
        table: ENCOUNTER_TABLES.SUMMIT_SWITCHBACKS,
        rate: 30,
      },
    },
  };

  // Helper function to scale species levels by badge tier
  function scaleSpeciesByTier(speciesTables, badgeTier, tierConfig) {
    const levelOffset = (badgeTier - 1) * 3;

    return speciesTables.map(table => ({
      ...table,
      slots: table.slots.map(slot => {
        const minLevel = slot.species !== undefined ? slot.minLevel : slot[1];
        const maxLevel = slot.species !== undefined ? slot.maxLevel : slot[2];
        return [
          slot.species !== undefined ? slot.species : slot[0],
          Math.max(1, minLevel + levelOffset),
          Math.min(100, maxLevel + levelOffset),
          slot.weight !== undefined ? slot.weight : slot[3],
        ];
      }),
    }));
  }

  // Helper to calculate scaled prize money
  function calculatePrize(basePrize, badgeCount, config) {
    const scaled = basePrize * Math.pow(config.scalePerBadge, badgeCount);
    return Math.min(config.maxPrize, Math.max(config.minPrize, Math.floor(scaled)));
  }

  // Helper to build a party with proper level scaling
  function buildScaledParty(partyTemplate, badgeCount, baseLevel) {
    const levelScale = badgeCount * 2;
    return partyTemplate.map(([speciesId, level]) => [
      speciesId,
      Math.min(100, level + levelScale),
    ]);
  }

  // Export configuration for use in trainers.js and documentation
  CD.encounterConfig = {
    BADGE_TIERS,
    ENCOUNTER_TABLES,
    TRAINER_CLASSES,
    PRIZE_SCALING,
    ENCOUNTER_RATES,
    MAP_ENCOUNTERS,
    scaleSpeciesByTier,
    calculatePrize,
    buildScaledParty,
    validateConfig,
  };

  // Validation: check that all required fields are present
  function validateConfig() {
    const issues = [];

    // Check badge tiers
    Object.values(BADGE_TIERS).forEach(tier => {
      if (tier.minLevel >= tier.maxLevel) {
        issues.push(`Badge tier ${tier.name} has invalid level range: ${tier.minLevel}-${tier.maxLevel}`);
      }
    });

    // Check encounter tables have valid species IDs
    const hasSpeciesRegistry = CD.species && typeof CD.species.get === 'function';
    Object.entries(ENCOUNTER_TABLES).forEach(([name, slots]) => {
      slots.forEach((slot, i) => {
        if (
          typeof slot.species !== 'number' ||
          !Number.isInteger(slot.species) ||
          slot.species < 1 ||
          (hasSpeciesRegistry && !CD.species.get(slot.species))
        ) {
          issues.push(`${name}[${i}]: invalid species ID ${slot.species}`);
        }
        if (slot.minLevel > slot.maxLevel) {
          issues.push(`${name}[${i}]: minLevel (${slot.minLevel}) > maxLevel (${slot.maxLevel})`);
        }
        if (slot.weight <= 0) {
          issues.push(`${name}[${i}]: invalid weight ${slot.weight}`);
        }
      });
    });

    // Check every MAP_ENCOUNTERS entry defines a non-empty table from ENCOUNTER_TABLES and valid rate
    const validTables = new Set(Object.values(ENCOUNTER_TABLES));
    Object.entries(MAP_ENCOUNTERS).forEach(([mapName, environments]) => {
      if (!environments || typeof environments !== 'object') {
        issues.push(`MAP_ENCOUNTERS.${mapName}: invalid environment configuration`);
        return;
      }
      Object.entries(environments).forEach(([env, entry]) => {
        if (!entry || !Array.isArray(entry.table) || entry.table.length === 0 || !validTables.has(entry.table)) {
          issues.push(`MAP_ENCOUNTERS.${mapName}.${env}: missing, empty, or unknown encounter table`);
        }
        if (
          entry &&
          (typeof entry.rate !== 'number' || !Number.isFinite(entry.rate) || entry.rate < 0 || entry.rate > 256)
        ) {
          issues.push(`MAP_ENCOUNTERS.${mapName}.${env}: rate ${entry.rate} is out of range 0-256`);
        }
      });
    });

    // Check trainer classes have valid prize bases
    Object.entries(TRAINER_CLASSES).forEach(([cls, data]) => {
      if (data.prizeBase < 10) {
        issues.push(`Trainer class ${cls}: prizeBase (${data.prizeBase}) is too low`);
      }
    });

    // Check rates are valid (0-256)
    Object.entries(ENCOUNTER_RATES).forEach(([type, rate]) => {
      if (rate < 0 || rate > 256) {
        issues.push(`Encounter rate ${type}: ${rate} is out of range 0-256`);
      }
    });

    if (issues.length > 0) {
      console.error('Encounter config validation failed:');
      issues.forEach(issue => console.error(`  - ${issue}`));
      return false;
    }

    return true;
  }

  // Initialize validation
  if (typeof window !== 'undefined' && window.CD && CD.encounterConfig) {
    const valid = validateConfig();
    if (valid) {
      console.log('Encounter configuration validated successfully');
    }
  }
})(window.CD);
