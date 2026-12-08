// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Welcome } from './Welcome';

describe('Welcome', () => {
  it('offers the demo and connection entry points without any network call', () => {
    render(<Welcome />);
    expect(screen.getByRole('button', { name: /Try Demo — No Setup Required/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Connect Your Local AI/ })).toBeTruthy();
    expect(screen.getByText('Your images. Your layers. Your hardware.')).toBeTruthy();
    expect(screen.getByText('Independent community project. Not affiliated with inclusionAI or Google.')).toBeTruthy();
  });
});
