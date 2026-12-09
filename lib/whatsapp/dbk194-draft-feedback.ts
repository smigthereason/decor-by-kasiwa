export function hasDraftExample(examples: string, example: string): boolean {
  return examples.split(/\r?\n/).some(line => line.trim() === example.trim());
}
export function appendDraftExample(examples: string, example: string): {examples:string; status:'added'|'duplicate'|'full'} {
  if (hasDraftExample(examples,example)) return {examples,status:'duplicate'};
  const next = (examples ? examples+'\n' : '')+example;
  return next.length>3000 ? {examples,status:'full'} : {examples:next,status:'added'};
}
