import { NgZone } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SLICE_MS, forEachInSlices } from './for-each-in-slices';

describe('forEachInSlices', () => {
  const items = [1, 2, 3, 4, 5];
  let zone: NgZone;
  let now: number;
  let visited: number[];
  let done: number;

  beforeEach(() => {
    zone = TestBed.inject(NgZone);
    now = 0;
    visited = [];
    done = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });

  const run = (itemTime: number) => forEachInSlices(items, item => {
    visited.push(item);
    now += itemTime;
  }, zone).subscribe(() => done++);

  it('visits a short list on subscribing', () => {
    run(1);

    expect(visited).toEqual(items);
    expect(done).toBe(1);
  });

  it('cuts a long work into slices and emits once, in the zone', async () => {
    let inZone = false;
    forEachInSlices(items, item => {
      visited.push(item);
      now += SLICE_MS / 2;
    }, zone).subscribe(() => inZone = NgZone.isInAngularZone());
    expect(visited).toEqual([1, 2]);

    await vi.waitFor(() => expect(visited).toEqual(items));
    expect(inZone).toBe(true);
  });

  it('moves on by one item when an item takes longer than a slice', async () => {
    run(SLICE_MS * 2);
    expect(visited).toEqual([1]);

    await vi.waitFor(() => expect(done).toBe(1));
    expect(visited).toEqual(items);
  });

  it('stops when it is unsubscribed', async () => {
    run(SLICE_MS).unsubscribe();

    await new Promise(resolve => setTimeout(resolve, 20));
    expect(visited).toEqual([1]);
    expect(done).toBe(0);
  });

  it('emits the error of an item, also of a later slice', async () => {
    const failed = new Error('bad row');
    let received: unknown;
    forEachInSlices(items, item => {
      now += SLICE_MS;
      if (item === 3) throw failed;
    }, zone).subscribe({ error: error => received = error });

    await vi.waitFor(() => expect(received).toBe(failed));
  });

  it('emits for an empty list', () => {
    forEachInSlices([], () => visited.push(0), zone).subscribe(() => done++);

    expect(done).toBe(1);
    expect(visited).toEqual([]);
  });
});
