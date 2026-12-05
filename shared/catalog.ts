// Typical effort weights for common chores, so parents get sensible defaults
// without ever thinking about points. 1 = a minute or two, 10 = a big job.

import type { Frequency } from "./types.js";

export interface CatalogChore {
  title: string;
  description: string;
  weight: number;
  frequency: Frequency;
  timesPerWeek?: number;
}

export const CHORE_CATALOG: CatalogChore[] = [
  { title: "Brush teeth (morning)", description: "Brush all your teeth for 2 minutes and rinse the sink.", weight: 1, frequency: "daily" },
  { title: "Brush teeth (bedtime)", description: "Brush all your teeth for 2 minutes and rinse the sink.", weight: 1, frequency: "daily" },
  { title: "Make bed", description: "Pull the sheets and blanket up flat, pillow at the top.", weight: 1, frequency: "daily" },
  { title: "Eat dinner", description: "Sit at the table and eat a good amount of your dinner, including some vegetables.", weight: 1, frequency: "daily" },
  { title: "Clear plate after dinner", description: "Scrape your plate into the trash, rinse it, and put plate, cup and silverware in the dishwasher or sink.", weight: 1, frequency: "daily" },
  { title: "Set the table", description: "Put out plates, cups, napkins and silverware for everyone before dinner.", weight: 2, frequency: "daily" },
  { title: "Get dressed and ready", description: "Clothes on, hair brushed, shoes by the door, backpack packed.", weight: 1, frequency: "daily" },
  { title: "Homework", description: "Finish all homework and put it back in your backpack.", weight: 3, frequency: "daily" },
  { title: "Feed the pet", description: "Fill the food bowl and fresh water.", weight: 1, frequency: "daily" },
  { title: "Put toys away", description: "All toys back in their bins or shelves; nothing left on the floor.", weight: 2, frequency: "daily" },
  { title: "Clean room", description: "Floor clear of clothes, toys and trash. Dirty clothes in the hamper, trash in the bin, bed made, desk tidy.", weight: 5, frequency: "weekly" },
  { title: "Put away laundry", description: "Fold or hang your clean clothes and put them in your drawers or closet.", weight: 3, frequency: "weekly" },
  { title: "Take out trash and recycling", description: "Empty the small bins into the big ones and take the big bins to the curb on trash day.", weight: 3, frequency: "weekly" },
  { title: "Vacuum", description: "Vacuum the whole floor of the room, including under the edges of the bed.", weight: 4, frequency: "weekly" },
  { title: "Clean bathroom sink", description: "Wipe the sink, counter and faucet; no toothpaste left behind.", weight: 3, frequency: "weekly" },
  { title: "Unload dishwasher", description: "Put every clean dish away in the right place.", weight: 2, frequency: "weekly", timesPerWeek: 2 },
  { title: "Help with yard work", description: "Help for at least 30 minutes with whatever yard job you're given.", weight: 6, frequency: "weekly" },
  { title: "Wash the car", description: "Wash and rinse the outside of the car with a grown-up.", weight: 7, frequency: "once" },
];

export function findCatalogChore(title: string): CatalogChore | undefined {
  const t = title.trim().toLowerCase();
  return CHORE_CATALOG.find((c) => c.title.toLowerCase() === t);
}

/** Chores a family starts with if a kid joins before any chores exist (and pre-ticked in "Add common chores"). */
export const STARTER_CHORE_TITLES = ["Brush teeth (morning)", "Brush teeth (bedtime)", "Eat dinner", "Clear plate after dinner", "Clean room"];
