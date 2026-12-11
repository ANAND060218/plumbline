jest.mock('@forge/sql', () => ({
  sql: { prepare: jest.fn() },
}));
jest.mock('../sql/migration', () => ({
  runMigration: jest.fn(),
}));

import { sql } from '@forge/sql';
import { listRfiRecords } from '../services/rfiStore';

describe('listRfiRecords', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    sql.prepare.mockReturnValue({
      execute: jest.fn().mockResolvedValue({ rows: [] }),
    });
  });

  it('uses a validated literal limit supported by Forge SQL', async () => {
    await listRfiRecords(10);

    expect(sql.prepare).toHaveBeenCalledWith(
      'SELECT issue_key, status, analysis_json, updated_at FROM rfi_records ORDER BY updated_at DESC LIMIT 10',
    );
    expect(sql.prepare.mock.results[0].value.execute).toHaveBeenCalledTimes(1);
  });

  it('rejects limits outside the supported range', async () => {
    await expect(listRfiRecords(26)).rejects.toThrow('between 1 and 25');
    expect(sql.prepare).not.toHaveBeenCalled();
  });
});
