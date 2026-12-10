export const CONTEXT_PREFIX: string;
export function minimiseDynamicTurn(raw:unknown, options?:{isImage?:boolean}):string|null;
export function validDynamicTurn(raw:unknown):raw is string;
export function dynamicCaseField(raw:unknown,max:number):string|null;
