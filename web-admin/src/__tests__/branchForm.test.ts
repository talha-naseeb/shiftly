import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BranchesView } from '../components/BranchesView';
import {
  firstBranchError,
  validateBranchDraft,
  type BranchDraft,
} from '../services/branchForm';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const draft: BranchDraft = {
  name: 'Riyadh HQ',
  nameAr: 'مقر الرياض',
  code: 'RUH-01',
  city: 'Riyadh',
  latitude: '24.7136',
  longitude: '46.6753',
  radiusMeters: 150,
};

describe('branch form validation', () => {
  it('accepts a complete draft', () => {
    expect(validateBranchDraft(draft)).toEqual({});
  });

  it('flags the Arabic name alone when only it is missing', () => {
    const errors = validateBranchDraft({ ...draft, nameAr: '   ' });
    expect(Object.keys(errors)).toEqual(['nameAr']);
    expect(errors.nameAr).toBe('Branch name (Arabic) is required.');
  });

  it('flags every missing required text field', () => {
    const errors = validateBranchDraft({
      ...draft,
      name: '',
      nameAr: '',
      code: '',
      city: '',
    });
    expect(Object.keys(errors).sort()).toEqual(['city', 'code', 'name', 'nameAr']);
  });

  it('rejects out-of-range coordinates and radius', () => {
    expect(
      validateBranchDraft({ ...draft, latitude: '91' }).latitude,
    ).toBeTruthy();
    expect(
      validateBranchDraft({ ...draft, longitude: 'not-a-number' }).longitude,
    ).toBeTruthy();
    expect(validateBranchDraft({ ...draft, radiusMeters: 9 }).radius).toBeTruthy();
    expect(validateBranchDraft({ ...draft, radiusMeters: NaN }).radius).toBeTruthy();
    expect(validateBranchDraft({ ...draft, radiusMeters: 10001 }).radius).toBeTruthy();
  });

  it('localises the first error for Arabic users', () => {
    expect(firstBranchError(validateBranchDraft({ ...draft, name: '' }), true)).toBe(
      'اسم الفرع بالإنجليزية مطلوب.',
    );
    expect(firstBranchError(validateBranchDraft(draft), true)).toBeNull();
    expect(firstBranchError(validateBranchDraft({ ...draft, city: '' }), false)).toBe(
      'City is required.',
    );
  });
});

describe('branch form submit', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    root = null;
    container.remove();
  });

  /**
   * jsdom fires submit handlers even on natively-invalid fields, so the browser
   * `required` attributes would not block anything here. Asserting noValidate is
   * the only way to prove handleSave is the gate that reports the missing name.
   */
  it('hands submit to handleSave instead of native validation', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    await act(async () => {
      root!.render(
        React.createElement(BranchesView, {
          isArabic: false,
          branches: [],
          onSave,
        }),
      );
    });

    const addButton = Array.from(container.querySelectorAll('button')).find((button) =>
      /Add New Branch/.test(button.textContent ?? ''),
    );
    expect(addButton).toBeTruthy();
    await act(async () => {
      addButton!.click();
    });

    const form = container.querySelector('form');
    expect(form).toBeTruthy();
    expect(form!.noValidate).toBe(true);

    const nameEn = container.querySelector('#branch-name-en') as HTMLInputElement;
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!;
      setValue.call(nameEn, 'Only English Name');
      nameEn.dispatchEvent(new Event('input', { bubbles: true }));
    });

    await act(async () => {
      form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(container.textContent).toContain('Branch name (Arabic) is required.');
    expect(onSave).not.toHaveBeenCalled();
  });
});
