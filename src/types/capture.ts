import type { PSEUDO_ELEMENTS } from "../constants/capture.js";

export type PseudoElementName = (typeof PSEUDO_ELEMENTS)[number];

export interface PseudoContent {
  text: string;
  images: string[];
}

export interface PseudoInsertion {
  owner: HTMLElement;
  pseudo: PseudoElementName;
  layer: HTMLElement;
}

export interface FieldText {
  text: string;
  placeholder: boolean;
}

export type FormField = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
