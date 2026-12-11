import { chunkSpecPage } from '../services/specChunker';

describe('chunkSpecPage', () => {
  it('chunks numbered ADF sections and pins their source page version', () => {
    const body = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          content: [{ type: 'text', text: '03 30 00 — Cast-in-Place Concrete' }],
        },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Typical slab thickness is 225 mm.' }],
        },
        {
          type: 'heading',
          content: [{ type: 'text', text: '07 84 00 — Firestopping' }],
        },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Seal rated penetrations.' }],
        },
      ],
    };

    expect(chunkSpecPage({
      pageId: 'page-1',
      pageTitle: 'Spec Book',
      versionNumber: 4,
      body,
    })).toEqual([
      {
        sectionNumber: '03 30 00',
        title: 'Cast-in-Place Concrete',
        text: '03 30 00 — Cast-in-Place Concrete\nTypical slab thickness is 225 mm.',
        pageId: 'page-1',
        pageTitle: 'Spec Book',
        versionNumber: 4,
      },
      {
        sectionNumber: '07 84 00',
        title: 'Firestopping',
        text: '07 84 00 — Firestopping\nSeal rated penetrations.',
        pageId: 'page-1',
        pageTitle: 'Spec Book',
        versionNumber: 4,
      },
    ]);
  });

  it('chunks ADF documents returned as serialized JSON strings', () => {
    const body = JSON.stringify({
      type: 'doc',
      content: [
        {
          type: 'heading',
          content: [{ type: 'text', text: '03 30 00 — Cast-in-Place Concrete' }],
        },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Typical Level 3 floor slabs are 225 mm thick.' }],
        },
      ],
    });

    expect(chunkSpecPage({
      pageId: 'page-1',
      pageTitle: 'Spec Book',
      versionNumber: 1,
      body,
    })).toMatchObject([
      {
        sectionNumber: '03 30 00',
        title: 'Cast-in-Place Concrete',
        text: expect.stringContaining('225 mm'),
      },
    ]);
  });

  it('rejects source pages without a valid version', () => {
    expect(() => chunkSpecPage({
      pageId: 'page-1',
      pageTitle: 'Spec Book',
      versionNumber: 0,
      body: '',
    })).toThrow('positive page version');
  });
});
