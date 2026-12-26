// GENERATED FILE - do not edit by hand.
// Run `node scripts/sync-words.mjs` to regenerate from the Kotlin packs in
// app/src/main/java/io/github/whoissaaif/impostor/game/WordPacks.kt,
// which is the single source of truth for word and hint content.

import type { SecretWord } from './model';

export const CATEGORIES = ["animals", "food", "objects", "movies", "places", "jobs"] as const;

export const PACKS: Readonly<Record<string, readonly SecretWord[]>> = {
  "animals": [
    { word: "Elephant", hints: ["memory", "circus", "ivory"], category: "animals" },
    { word: "Penguin", hints: ["tuxedo", "huddle", "Antarctica"], category: "animals" },
    { word: "Octopus", hints: ["camouflage", "eight", "ink"], category: "animals" },
    { word: "Kangaroo", hints: ["pouch", "boxing", "outback"], category: "animals" },
    { word: "Chameleon", hints: ["disguise", "patience", "blend"], category: "animals" },
    { word: "Beaver", hints: ["dam", "industrious", "timber"], category: "animals" },
    { word: "Owl", hints: ["wisdom", "night", "silent"], category: "animals" },
    { word: "Crocodile", hints: ["tears", "ambush", "ancient"], category: "animals" },
    { word: "Bat", hints: ["echo", "cave", "vampire"], category: "animals" },
    { word: "Peacock", hints: ["vanity", "fan", "strut"], category: "animals" },
  ],
  "food": [
    { word: "Pizza", hints: ["delivery", "slice", "Naples"], category: "food" },
    { word: "Sushi", hints: ["raw", "precision", "conveyor"], category: "food" },
    { word: "Pancake", hints: ["flip", "Tuesday", "syrup"], category: "food" },
    { word: "Popcorn", hints: ["cinema", "burst", "kernel"], category: "food" },
    { word: "Spaghetti", hints: ["tangle", "fork", "Bologna"], category: "food" },
    { word: "Chocolate", hints: ["temptation", "melt", "cocoa"], category: "food" },
    { word: "Curry", hints: ["heat", "simmer", "spice"], category: "food" },
    { word: "Bagel", hints: ["hole", "boiled", "deli"], category: "food" },
    { word: "Honey", hints: ["hive", "patience", "bear"], category: "food" },
    { word: "Cheese", hints: ["ageing", "mouse", "rind"], category: "food" },
  ],
  "objects": [
    { word: "Hammer", hints: ["thunder", "nail", "judge"], category: "objects" },
    { word: "Umbrella", hints: ["forecast", "shelter", "gust"], category: "objects" },
    { word: "Mirror", hints: ["vanity", "twin", "fairytale"], category: "objects" },
    { word: "Candle", hints: ["vigil", "wax", "birthday"], category: "objects" },
    { word: "Key", hints: ["trust", "lock", "pocket"], category: "objects" },
    { word: "Clock", hints: ["tick", "deadline", "grandfather"], category: "objects" },
    { word: "Ladder", hints: ["superstition", "rung", "climb"], category: "objects" },
    { word: "Compass", hints: ["direction", "needle", "lost"], category: "objects" },
    { word: "Suitcase", hints: ["departure", "packing", "carousel"], category: "objects" },
    { word: "Telescope", hints: ["distance", "Galileo", "patience"], category: "objects" },
  ],
  "movies": [
    { word: "Titanic", hints: ["iceberg", "door", "1912"], category: "movies" },
    { word: "Jaws", hints: ["shark", "beach", "theme"], category: "movies" },
    { word: "Frozen", hints: ["snow", "sisters", "thaw"], category: "movies" },
    { word: "Inception", hints: ["dream", "spinning", "layers"], category: "movies" },
    { word: "Rocky", hints: ["steps", "boxing", "montage"], category: "movies" },
    { word: "Shrek", hints: ["swamp", "ogre", "onion"], category: "movies" },
    { word: "Gladiator", hints: ["arena", "Rome", "revenge"], category: "movies" },
    { word: "Up", hints: ["balloons", "grief", "scout"], category: "movies" },
    { word: "Psycho", hints: ["shower", "motel", "strings"], category: "movies" },
    { word: "Interstellar", hints: ["corn", "relativity", "bookshelf"], category: "movies" },
  ],
  "places": [
    { word: "Library", hints: ["silence", "overdue", "stacks"], category: "places" },
    { word: "Airport", hints: ["waiting", "departure", "security"], category: "places" },
    { word: "Museum", hints: ["exhibit", "hush", "curator"], category: "places" },
    { word: "Hospital", hints: ["waiting", "antiseptic", "charts"], category: "places" },
    { word: "Beach", hints: ["tide", "sunscreen", "shells"], category: "places" },
    { word: "Cathedral", hints: ["echo", "spire", "hymn"], category: "places" },
    { word: "Market", hints: ["haggling", "stalls", "produce"], category: "places" },
    { word: "Cinema", hints: ["trailers", "recline", "usher"], category: "places" },
    { word: "Prison", hints: ["bars", "sentence", "yard"], category: "places" },
    { word: "Volcano", hints: ["eruption", "lava", "Pompeii"], category: "places" },
  ],
  "jobs": [
    { word: "Chef", hints: ["heat", "plating", "knives"], category: "jobs" },
    { word: "Pilot", hints: ["altitude", "checklist", "uniform"], category: "jobs" },
    { word: "Teacher", hints: ["patience", "marking", "bell"], category: "jobs" },
    { word: "Firefighter", hints: ["ladder", "siren", "pole"], category: "jobs" },
    { word: "Surgeon", hints: ["steady", "scrub", "scalpel"], category: "jobs" },
    { word: "Barber", hints: ["chair", "clippers", "mirror"], category: "jobs" },
    { word: "Farmer", hints: ["dawn", "harvest", "weather"], category: "jobs" },
    { word: "Lawyer", hints: ["objection", "billable", "suit"], category: "jobs" },
    { word: "Lifeguard", hints: ["whistle", "tower", "rescue"], category: "jobs" },
    { word: "Plumber", hints: ["leak", "wrench", "pipe"], category: "jobs" },
  ],
};
