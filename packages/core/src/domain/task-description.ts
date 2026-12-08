const EXCERPT_LENGTH = 140;

/** First non-empty line of the description, ending in "…" when the description continues past it. */
export function taskDescriptionExcerpt(description: string) {
  const lines = description.split(/\r\n|\n|\r/).map((entry) => entry.trim());
  const index = lines.findIndex(Boolean);
  if (index < 0) return null;
  const characters = [...lines[index]!];
  const more = characters.length > EXCERPT_LENGTH || lines.slice(index + 1).some(Boolean);
  const excerpt = characters.slice(0, EXCERPT_LENGTH).join("");
  return more ? `${excerpt}…` : excerpt;
}
