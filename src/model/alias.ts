/**
 * True if an atom alias can be kept on a chemical atom (an empty one can). Refused: text that marks a shape
 * (t_95, or t_95_0 anywhere, as Chemotion looks for it), and text that another reader could take for the
 * next line of the file.
 */
export function isKeptAlias(text: string): boolean {
  return !/[\r\n]|^(?:M  |>|\$\$\$\$)|^t_\d+$|t_\d+_\d+/.test(text);
}
