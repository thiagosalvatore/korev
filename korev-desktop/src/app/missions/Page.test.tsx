import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { Button } from '../../design-system';
import { Page } from './Page';

afterEach(cleanup);

it('keeps the actions of the header out of the area that drags the window', () => {
  render(<Page title="Mission" actions={<Button>Review</Button>} />);
  const action = screen.getByRole('button', { name: 'Review' });
  expect(action.closest('[class*="app-region:no-drag"]')).toBeTruthy();
});
