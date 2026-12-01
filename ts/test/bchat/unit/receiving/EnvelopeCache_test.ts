import { expect } from 'chai';
import Sinon from 'sinon';

import { TTL_DEFAULT } from '../../../../bchat/constants';
import { StringUtils } from '../../../../bchat/utils';
import { SignalService } from '../../../../protobuf';
import {
  getAllFromCache,
  getAllFromCacheForSource,
  MAX_WAITING_PER_GROUP,
} from '../../../../receiver/cache';
import { TestUtils } from '../../../test-utils';

function stubCache(items: Array<Record<string, any>>) {
  TestUtils.stubData('getUnprocessedCount').resolves(items.length);
  TestUtils.stubData('getAllUnprocessed').resolves(items);
}

describe('getAllFromCache', () => {
  TestUtils.stubWindowLog();

  let removeUnprocessed: Sinon.SinonStub;
  let updateUnprocessedAttempts: Sinon.SinonStub;

  beforeEach(() => {
    removeUnprocessed = TestUtils.stubData('removeUnprocessed').resolves();
    updateUnprocessedAttempts = TestUtils.stubData('updateUnprocessedAttempts').resolves();
  });

  afterEach(() => {
    Sinon.restore();
  });

  it('removes an envelope on its 10th attempt', async () => {
    stubCache([{ id: 'one-to-one', attempts: 9, timestamp: Date.now() }]);

    await getAllFromCache();

    expect(removeUnprocessed.calledOnceWith('one-to-one')).to.equal(true);
  });

  it('bumps the attempts of an envelope below 10 attempts', async () => {
    stubCache([{ id: 'one-to-one', attempts: 3, timestamp: Date.now() }]);

    await getAllFromCache();

    expect(updateUnprocessedAttempts.calledOnceWith('one-to-one', 4)).to.equal(true);
    expect(removeUnprocessed.called).to.equal(false);
  });

  it('keeps an undecrypted group envelope past 10 attempts while it is younger than the TTL', async () => {
    stubCache([
      {
        id: 'group-waiting-for-key',
        senderIdentity: 'sender',
        attempts: 25,
        timestamp: Date.now() - TTL_DEFAULT.TTL_MAX + 60 * 1000,
      },
    ]);

    await getAllFromCache();

    expect(removeUnprocessed.called).to.equal(false);
    expect(updateUnprocessedAttempts.calledOnceWith('group-waiting-for-key', 26)).to.equal(true);
  });

  it('removes an undecrypted group envelope once it is older than the TTL', async () => {
    stubCache([
      {
        id: 'group-waiting-for-key',
        senderIdentity: 'sender',
        attempts: 2,
        timestamp: Date.now() - TTL_DEFAULT.TTL_MAX - 60 * 1000,
      },
    ]);

    await getAllFromCache();

    expect(removeUnprocessed.calledOnceWith('group-waiting-for-key')).to.equal(true);
  });

  it('still removes an already decrypted group envelope on its 10th attempt', async () => {
    stubCache([
      {
        id: 'group-decrypted',
        senderIdentity: 'sender',
        decrypted: 'abc',
        attempts: 9,
        timestamp: Date.now(),
      },
    ]);

    await getAllFromCache();

    expect(removeUnprocessed.calledOnceWith('group-decrypted')).to.equal(true);
  });
});

describe('getAllFromCacheForSource', () => {
  TestUtils.stubWindowLog();

  let updateUnprocessedAttempts: Sinon.SinonStub;

  // like receiver.ts caches a group message: the envelope's source is the group, and
  // senderIdentity the member who sent it
  function cachedGroupMessage(id: string, groupId: string) {
    const envelope = SignalService.Envelope.encode({
      type: SignalService.Envelope.Type.CLOSED_GROUP_MESSAGE,
      source: groupId,
      timestamp: Date.now(),
    }).finish();
    return {
      id,
      envelope: StringUtils.decode(envelope, 'base64'),
      senderIdentity: 'member',
      attempts: 1,
      timestamp: Date.now(),
    };
  }

  beforeEach(() => {
    TestUtils.stubData('removeUnprocessed').resolves();
    updateUnprocessedAttempts = TestUtils.stubData('updateUnprocessedAttempts').resolves();
  });

  afterEach(() => {
    Sinon.restore();
  });

  it('only returns the cached messages of that group, not those of other groups', async () => {
    stubCache([cachedGroupMessage('ours', 'group-a'), cachedGroupMessage('other', 'group-b')]);

    const items = await getAllFromCacheForSource('group-a');

    expect(items.map(item => item.id)).to.deep.equal(['ours']);
  });

  it('only bumps the attempts of the messages it returns', async () => {
    stubCache([cachedGroupMessage('ours', 'group-a'), cachedGroupMessage('other', 'group-b')]);

    await getAllFromCacheForSource('group-a');

    expect(updateUnprocessedAttempts.calledOnceWith('ours', 2)).to.equal(true);
  });

  it('uses the source saved once a message was decrypted', async () => {
    stubCache([
      { ...cachedGroupMessage('decrypted', 'group-a'), source: 'group-a', decrypted: 'x' },
    ]);

    const items = await getAllFromCacheForSource('group-a');

    expect(items.map(item => item.id)).to.deep.equal(['decrypted']);
  });

  it('leaves out a cached message whose envelope cannot be read', async () => {
    stubCache([{ id: 'broken', envelope: 'not an envelope', attempts: 1, timestamp: Date.now() }]);

    const items = await getAllFromCacheForSource('group-a');

    expect(items).to.deep.equal([]);
  });
});

describe('getAllFromCache over the cache limit', () => {
  TestUtils.stubWindowLog();

  let removeUnprocessed: Sinon.SinonStub;

  function waitingGroupMessage(id: string, groupId: string, ageMs: number) {
    const envelope = SignalService.Envelope.encode({
      type: SignalService.Envelope.Type.CLOSED_GROUP_MESSAGE,
      source: groupId,
      timestamp: Date.now(),
    }).finish();
    return {
      id,
      envelope: StringUtils.decode(envelope, 'base64'),
      senderIdentity: 'member',
      attempts: 1,
      timestamp: Date.now() - ageMs,
    };
  }

  function removedIds() {
    return removeUnprocessed.getCalls().flatMap(call => call.args[0] as Array<string>);
  }

  beforeEach(() => {
    removeUnprocessed = TestUtils.stubData('removeUnprocessed').resolves();
    TestUtils.stubData('updateUnprocessedAttempts').resolves();
  });

  afterEach(() => {
    Sinon.restore();
  });

  it('keeps a pending 1:1 envelope when waiting group messages fill the cache', async () => {
    const waiting = _range(1600).map(i => waitingGroupMessage(`g${i}`, 'group-a', i * 1000));
    const oneToOne = { id: 'one-to-one', attempts: 1, timestamp: Date.now() };
    TestUtils.stubData('getUnprocessedCount').resolves(waiting.length + 1);
    TestUtils.stubData('getAllUnprocessed').resolves([...waiting, oneToOne]);

    const items = await getAllFromCache();

    expect(items.map(item => item.id)).to.include('one-to-one');
    expect(removedIds()).to.not.include('one-to-one');
  });

  it('keeps only the newest waiting messages of each group', async () => {
    const groupA = _range(1600).map(i => waitingGroupMessage(`a${i}`, 'group-a', i * 1000));
    const groupB = _range(10).map(i => waitingGroupMessage(`b${i}`, 'group-b', i * 1000));
    TestUtils.stubData('getUnprocessedCount').resolves(groupA.length + groupB.length);
    TestUtils.stubData('getAllUnprocessed').resolves([...groupA, ...groupB]);

    const items = await getAllFromCache();
    const kept = items.map(item => item.id);

    expect(kept.filter(id => id.startsWith('a'))).to.have.length(MAX_WAITING_PER_GROUP);
    // the newest of group A (smallest age) are the ones kept
    expect(kept).to.include('a0');
    expect(kept).to.not.include(`a${MAX_WAITING_PER_GROUP}`);
    expect(kept.filter(id => id.startsWith('b'))).to.have.length(10);
  });

  it('still removes the other envelopes when there are more than the limit of them', async () => {
    const others = _range(1600).map(i => ({ id: `o${i}`, attempts: 1, timestamp: Date.now() }));
    const waiting = waitingGroupMessage('waiting', 'group-a', 1000);
    TestUtils.stubData('getUnprocessedCount').resolves(others.length + 1);
    TestUtils.stubData('getAllUnprocessed').resolves([...others, waiting]);

    const items = await getAllFromCache();

    expect(items.map(item => item.id)).to.deep.equal(['waiting']);
    expect(removedIds()).to.have.length(1600);
  });
});

function _range(n: number) {
  return Array.from({ length: n }, (_v, i) => i);
}
