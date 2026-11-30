import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AchievementsView from '../AchievementsView';
import { writeSharedChild } from '../ChildSwitcher';
import { parentApiJson } from '../parentApi';

jest.mock('../parentApi', () => ({ parentApiJson: jest.fn() }));

test('shows the selected child’s achievement gallery and class filters', async () => {
  localStorage.setItem('token', 'parent-achievement-test');
  writeSharedChild({ id: 'child-2', name: 'Maya' });
  parentApiJson.mockResolvedValue({
    school: { name: 'Test School' },
    children: [
      { studentId: 'child-1', studentName: 'Asha', achievements: [{ title: 'Science Fair' }] },
      {
        studentId: 'child-2',
        studentName: 'Maya',
        academicContext: { activeSession: '2026-2027', className: '6' },
        achievements: [
          { _id: 'current', title: 'Debate Prize', category: 'Academic', session: '2026-2027' },
          { _id: 'previous', title: 'Art Award', category: 'Extra-Curricular', session: '2025-2026', className: '5' },
        ],
      },
    ],
  });

  try {
    render(<AchievementsView />, { wrapper: MemoryRouter });
    expect(await screen.findByRole('button', { name: /Debate Prize/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Art Award/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Class 6', { selector: 'summary span' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Class 5' }));
    expect(screen.getByRole('button', { name: /Art Award/ })).toBeInTheDocument();

    act(() => {
      writeSharedChild({ id: 'child-1', name: 'Asha' });
      EventTarget.prototype.dispatchEvent.call(window, new Event('parent:child-selection'));
    });
    expect(screen.getByRole('button', { name: /Science Fair/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Debate Prize/ })).not.toBeInTheDocument();
  } finally {
    localStorage.clear();
  }
});
