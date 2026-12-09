// FILE: client/test/places.test.js  (Vitest) - tests station -> state/city lookup in src/itineraryHelpers.js.

import { describe, expect, it } from 'vitest';
import { placeForStation, stateForCity } from '../src/itineraryHelpers.js';

describe('state and city from a station name (filling a leg from a ticket PDF)', () => {
  it('reads "<city> Jn" and IRCTC names with a code', () => {
    expect(placeForStation('Pune Jn')).toEqual({ state: 'Maharashtra', city: 'Pune' });
    expect(placeForStation('JAIPUR JN (JP)')).toEqual({ state: 'Rajasthan', city: 'Jaipur' });
  });
  it('knows railway names that differ from the city', () => {
    expect(placeForStation('MADGAON (MAO)')).toEqual({ state: 'Goa', city: 'Margao' });
    expect(placeForStation('H NIZAMUDDIN (NZM)')).toEqual({ state: 'Delhi', city: 'New Delhi' });
    expect(placeForStation('KSR BENGALURU (SBC)')).toEqual({ state: 'Karnataka', city: 'Bengaluru' });
  });
  it('leaves unknown stations for the rep to fill in', () => {
    expect(placeForStation('VASAI ROAD (BSR)')).toBeNull();
    expect(placeForStation('')).toBeNull();
  });
  it('finds the state of a city in the list', () => {
    expect(stateForCity('Jaipur')).toBe('Rajasthan');
    expect(stateForCity('Atlantis')).toBe('');
  });
});
