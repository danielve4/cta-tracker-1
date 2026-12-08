// Searching the destination picker's list. Angular-free so the matching and order are unit-tested;
// DestinationPickerComponent only draws what this returns.

export interface DestinationOption {
  id: string;
  name: string;
  /** A short note beside the name, such as the ride's minutes from this stop by the timetable. */
  detail?: string;
}

/** `Clark & Division (Red Line)` → `clark and division red line`: lower case, no accents or punctuation. */
export function normalizeForSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * The options whose name holds every word typed, best matches first. A word matches the start of a
 * word in the name ("div" finds Division, "95" finds 95th), so "clark div" finds Clark & Division
 * whatever order the words come in. A name that starts with the query comes first, then names where
 * every word starts a word, then the rest; within each, the list keeps its own order, which for a
 * train line is the order of its stations. An empty query returns the list as it is.
 */
export function searchDestinations<T extends DestinationOption>(options: readonly T[], query: string): T[] {
  const typed = normalizeForSearch(query);
  if (!typed) {
    return [...options];
  }
  const words = typed.split(' ');
  const ranked: { option: T; rank: number; index: number }[] = [];
  options.forEach((option, index) => {
    const name = normalizeForSearch(option.name);
    const nameWords = name.split(' ');
    let rank: number;
    if (name.startsWith(typed)) {
      rank = 0;
    } else if (words.every(word => nameWords.some(nameWord => nameWord.startsWith(word)))) {
      rank = 1;
    } else if (words.every(word => name.includes(word))) {
      rank = 2;
    } else {
      return;
    }
    ranked.push({ option, rank, index });
  });
  return ranked.sort((a, b) => a.rank - b.rank || a.index - b.index).map(({ option }) => option);
}
