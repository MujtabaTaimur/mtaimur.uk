import type { Car, CarId } from './types.ts';
import { r8 } from './r8.ts';

/** In the order they appear on the start screen. */
export const CARS: Car[] = [r8];
export const carById = (id: string): Car => CARS.find((c) => c.id === id) ?? r8;
export type { Car, CarId };
