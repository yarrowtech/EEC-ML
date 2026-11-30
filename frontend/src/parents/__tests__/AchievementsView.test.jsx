import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AchievementsView from '../AchievementsView';
import { writeSharedChild } from '../ChildSwitcher';
import { parentApiFetch, parentApiJson } from '../parentApi';

jest.mock('../parentApi', () => ({ parentApiFetch: jest.fn(), parentApiJson: jest.fn() }));

test('downloads a generated certificate as a PNG', async () => {
  localStorage.setItem('token', 'parent-test-generated-png');
  parentApiJson.mockResolvedValue({
    school: { name: 'Test School', principalName: 'Ravi Sen' },
    children: [{ studentId: 'child-1', studentName: 'Maya', classTeacher: 'Anita Roy', achievements: [{ title: 'Art Award' }] }],
  });
  const context = {
    fillRect: jest.fn(), beginPath: jest.fn(), moveTo: jest.fn(), lineTo: jest.fn(),
    fill: jest.fn(), strokeRect: jest.fn(), fillText: jest.fn(), stroke: jest.fn(),
  };
  const getContext = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
  const toDataURL = jest.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,cG5n');
  const downloads = [];
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
    downloads.push(this.download);
  });

  try {
    render(<AchievementsView />, { wrapper: MemoryRouter });
    fireEvent.click(await screen.findByRole('button', { name: 'Download' }));
    await screen.findByRole('button', { name: 'Download' });
    expect(downloads).toEqual(['Art_Award.png']);
    expect(toDataURL).toHaveBeenCalledWith('image/png');
    expect(context.fillText.mock.calls.map(([text]) => text)).toEqual(expect.arrayContaining([
      'Test School', 'Maya', 'Art Award', 'Anita Roy', 'Ravi Sen',
    ]));
  } finally {
    click.mockRestore();
    getContext.mockRestore();
    toDataURL.mockRestore();
  }
});

test('downloads an uploaded certificate using its file type', async () => {
  localStorage.setItem('token', 'parent-test-uploaded-pdf');
  const certificateUrl = 'https://example.com/certificate';
  parentApiJson.mockResolvedValue({
    children: [{ studentId: 'child-1', achievements: [{ _id: 'award-1', title: 'Art Award', certificateUrl }] }],
  });
  const pdf = new Blob(['certificate'], { type: 'application/pdf' });
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  parentApiFetch.mockResolvedValue({ ok: true, blob: async () => pdf });
  URL.createObjectURL = jest.fn(() => 'blob:certificate');
  URL.revokeObjectURL = jest.fn();
  const downloads = [];
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
    downloads.push(this.download);
  });

  try {
    render(<AchievementsView />, { wrapper: MemoryRouter });
    fireEvent.click(await screen.findByRole('button', { name: 'Download' }));
    await screen.findByRole('button', { name: 'Download' });
    expect(parentApiFetch).toHaveBeenCalledWith('/api/parent/auth/achievements/child-1/award-1/certificate', {}, expect.any(Function));
    expect(downloads).toEqual(['Art_Award.pdf']);
  } finally {
    click.mockRestore();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  }
});

test('refreshes a cached empty gallery on entry and displays both certificate signers', async () => {
  const token = 'parent-certificate-test';
  localStorage.setItem('token', token);
  const child = { studentId: 'child-1', studentName: 'Maya', classTeacher: 'Anita Roy' };
  localStorage.setItem(`parent:achievements:v4:${token.slice(-16)}`, JSON.stringify({
    at: Date.now(),
    data: { children: [{ ...child, achievements: [] }] },
  }));
  parentApiJson.mockResolvedValue({
    school: { name: 'Test School', principalName: 'Ravi Sen' },
    children: [{
      ...child,
      achievements: [{ title: 'Art Award', issuer: 'Class Teacher Anita Roy' }],
    }],
  });

  render(<AchievementsView />, { wrapper: MemoryRouter });

  expect(screen.queryByText('No achievements yet')).not.toBeInTheDocument();
  expect(await screen.findByRole('button', { name: /Art Award/ })).toBeInTheDocument();
  expect(await screen.findByText('Anita Roy')).toBeInTheDocument();
  expect(screen.getByText('Ravi Sen')).toBeInTheDocument();
  expect(screen.queryByText('Class Teacher Anita Roy')).not.toBeInTheDocument();
});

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
