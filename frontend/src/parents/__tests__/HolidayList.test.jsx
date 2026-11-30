import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import HolidayList from '../HolidayList';
import { parentApiJson } from '../parentApi';

jest.mock('../parentApi', () => ({ parentApiJson: jest.fn() }));
jest.mock('../useParentChildren', () => () => ({ selected: { id: 'child-2' }, loading: false }));

test('shows holidays and published exams for the selected child in the shared calendar', async () => {
  const date = `${new Date().getFullYear()}-12-31`;
  parentApiJson.mockImplementation(async (path) => path === '/api/holidays/parent'
    ? { holidays: [{ _id: 'holiday', name: 'School Closure', date }] }
    : { children: [
      { studentId: 'child-1', groups: [{ _id: 'other', title: 'Other Child Exam', status: 'Published', startDate: date }] },
      { studentId: 'child-2', groups: [
        { _id: 'published', title: 'Published Math Exam', status: 'Published', startDate: date },
        { _id: 'draft', title: 'Draft Exam', status: 'Draft', startDate: date },
      ] },
    ] });

  render(<HolidayList />, { wrapper: MemoryRouter });
  fireEvent.click(screen.getByRole('button', { name: 'Events' }));

  expect(await screen.findByText('Published Math Exam')).toBeInTheDocument();
  expect(screen.getByText('School Closure')).toBeInTheDocument();
  expect(screen.queryByText('Other Child Exam')).not.toBeInTheDocument();
  expect(screen.queryByText('Draft Exam')).not.toBeInTheDocument();
});
