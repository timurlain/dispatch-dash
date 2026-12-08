import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useGameState } from './useGameState';
import { rounds } from '../data/rounds';

const round2 = rounds[2];

function setup() {
  return renderHook(() => useGameState(round2));
}

describe('useGameState undo', () => {
  it('starts with nothing to undo', () => {
    const { result } = setup();
    expect(result.current.canUndo).toBe(false);
  });

  it('undoes taps one by one', () => {
    const { result } = setup();
    act(() => result.current.toggleCustomer('A'));
    act(() => result.current.toggleCustomer('B'));
    expect(result.current.routes.get('V1')).toEqual(['A', 'B']);

    act(() => result.current.undo());
    expect(result.current.routes.get('V1')).toEqual(['A']);
    act(() => result.current.undo());
    expect(result.current.routes.get('V1')).toEqual([]);
    expect(result.current.canUndo).toBe(false);
  });

  it('undoes a clear', () => {
    const { result } = setup();
    act(() => result.current.toggleCustomer('A'));
    act(() => result.current.reset());
    expect(result.current.totalVisited).toBe(0);

    act(() => result.current.undo());
    expect(result.current.routes.get('V1')).toEqual(['A']);
  });

  it('undoing a move back to another truck restores that truck as active', () => {
    const { result } = setup();
    act(() => result.current.toggleCustomer('A'));
    act(() => result.current.setActiveVehicleId('V2'));
    act(() => result.current.toggleCustomer('A'));
    expect(result.current.routes.get('V1')).toEqual([]);
    expect(result.current.routes.get('V2')).toEqual(['A']);

    act(() => result.current.undo());
    expect(result.current.routes.get('V1')).toEqual(['A']);
    expect(result.current.routes.get('V2')).toEqual([]);
    expect(result.current.activeVehicleId).toBe('V2');
  });

  it('removeCustomer takes a stop off any truck and is undoable', () => {
    const { result } = setup();
    act(() => result.current.toggleCustomer('A'));
    act(() => result.current.toggleCustomer('C'));
    act(() => result.current.removeCustomer('A'));
    expect(result.current.routes.get('V1')).toEqual(['C']);

    act(() => result.current.undo());
    expect(result.current.routes.get('V1')).toEqual(['A', 'C']);
  });

  it('switching trucks is not an undo step', () => {
    const { result } = setup();
    act(() => result.current.setActiveVehicleId('V3'));
    expect(result.current.canUndo).toBe(false);
  });
});

describe('useGameState moveStop', () => {
  it('reorders a stop within a truck and undoes it in one step', () => {
    const { result } = setup();
    ['A', 'B', 'C'].forEach(id => act(() => result.current.toggleCustomer(id)));
    act(() => result.current.moveStop('C', 'V1', 0));
    expect(result.current.routes.get('V1')).toEqual(['C', 'A', 'B']);
    act(() => result.current.undo());
    expect(result.current.routes.get('V1')).toEqual(['A', 'B', 'C']);
  });

  it('moves a stop to another truck before a given stop', () => {
    const { result } = setup();
    act(() => result.current.toggleCustomer('A'));
    act(() => result.current.setActiveVehicleId('V2'));
    act(() => result.current.toggleCustomer('B'));
    act(() => result.current.toggleCustomer('C'));
    act(() => result.current.moveStop('A', 'V2', 1));
    expect(result.current.routes.get('V1')).toEqual([]);
    expect(result.current.routes.get('V2')).toEqual(['B', 'A', 'C']);
  });

  it('adds an unassigned customer and ignores a no-op move', () => {
    const { result } = setup();
    act(() => result.current.toggleCustomer('A'));
    act(() => result.current.moveStop('D', 'V1', 0));
    expect(result.current.routes.get('V1')).toEqual(['D', 'A']);
    act(() => result.current.moveStop('D', 'V1', 0));
    act(() => result.current.undo());
    expect(result.current.routes.get('V1')).toEqual(['A']);
  });
});
