/** Compact mobile filter row: current choice visible, every omitted option reachable. */
export function compactChatFilterLayout<T extends string>(primary: readonly T[], overflow: readonly T[], selected:string) {
  const visible = primary.slice(0,3) as string[]
  if (!visible.includes(selected) && visible.length) visible[visible.length-1]=selected
  return { visible, overflow:[...primary,...overflow].filter(filter=>!visible.includes(filter)) }
}
