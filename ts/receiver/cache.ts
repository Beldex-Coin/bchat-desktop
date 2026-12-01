import { EnvelopePlus } from './types';
import { StringUtils } from '../bchat/utils';
import _ from 'lodash';
import { TTL_DEFAULT } from '../bchat/constants';
import { SignalService } from '../protobuf';
import {
  getAllUnprocessed,
  getUnprocessedById,
  getUnprocessedCount,
  removeUnprocessed,
  saveUnprocessed,
  UnprocessedParameter,
  updateUnprocessedAttempts,
  updateUnprocessedWithData,
} from '../data/data';

export async function removeFromCache(envelope: EnvelopePlus) {
  const { id } = envelope;
  // window?.log?.info(`removing from cache envelope: ${id}`);
  return removeUnprocessed(id);
}

export async function addToCache(
  envelope: EnvelopePlus,
  plaintext: ArrayBuffer,
  messageHash: string
) {
  const { id } = envelope;
  // window?.log?.info(`adding to cache envelope: ${id}`);

  const encodedEnvelope = StringUtils.decode(plaintext, 'base64');
  const data: UnprocessedParameter = {
    id,
    version: 2,
    envelope: encodedEnvelope,
    messageHash,
    timestamp: Date.now(),
    attempts: 1,
  };

  if (envelope.senderIdentity) {
    data.senderIdentity = envelope.senderIdentity;
  }
  return saveUnprocessed(data);
}

const MAX_CACHED_ENVELOPES = 1500;
// group messages waiting for a keypair kept per group once the cache is over the limit above
export const MAX_WAITING_PER_GROUP = 200;
const REMOVE_CHUNK = 500;

async function removeCachedIds(ids: Array<string>) {
  await _.chunk(ids, REMOVE_CHUNK).reduce(async (previous, chunk) => {
    await previous;
    await removeUnprocessed(chunk);
  }, Promise.resolve());
}

/**
 * Over MAX_CACHED_ENVELOPES the cache is trimmed instead of reprocessed:
 * - group messages waiting for a keypair: the expired ones go, and only the newest
 *   MAX_WAITING_PER_GROUP of each group are kept (they are replayed when the keypair arrives)
 * - all other envelopes go if there are still more than MAX_CACHED_ENVELOPES of them
 * so a busy group whose keypair is late can't wipe the 1:1 messages still waiting in the cache.
 */
async function fetchAllFromCache(): Promise<Array<any>> {
  const count = await getUnprocessedCount();
  const items = await getAllUnprocessed();

  if (count <= MAX_CACHED_ENVELOPES) {
    return items;
  }

  const [waiting, others] = _.partition(items, isWaitingForGroupKeypair);
  const toRemove: Array<string> = [];
  const now = Date.now();

  _.forEach(
    _.groupBy(waiting, item => getCachedEnvelopeSource(item) || ''),
    groupItems => {
      const newestFirst = _.orderBy(groupItems, item => _.toNumber(item.timestamp || 0), 'desc');
      newestFirst.forEach((item, index) => {
        const expired = now - _.toNumber(item.timestamp || 0) > TTL_DEFAULT.TTL_MAX;
        if (expired || index >= MAX_WAITING_PER_GROUP) {
          toRemove.push(item.id);
        }
      });
    }
  );

  if (others.length > MAX_CACHED_ENVELOPES) {
    toRemove.push(...others.map(item => item.id));
  }

  if (toRemove.length) {
    await removeCachedIds(toRemove);
    window?.log?.warn(
      `There were ${count} messages in cache. Removed ${toRemove.length} instead of reprocessing`
    );
  }

  const removed = new Set(toRemove);
  // keeps the order of the cache (oldest first)
  return items.filter(item => !removed.has(item.id));
}

/**
 * A closed group message we could not decrypt yet is waiting for an encryption keypair, which can
 * arrive much later than 10 reloads of the cache. Those are kept until the message would have
 * expired on the network anyway, instead of being dropped after a number of attempts.
 */
function isWaitingForGroupKeypair(item: any) {
  return !!item.senderIdentity && !item.decrypted;
}

async function bumpAttemptsOrRemove(item: any) {
  const attempts = _.toNumber(item.attempts || 0) + 1;
  const shouldRemove = isWaitingForGroupKeypair(item)
    ? Date.now() - _.toNumber(item.timestamp || 0) > TTL_DEFAULT.TTL_MAX
    : attempts >= 10;

  try {
    if (shouldRemove) {
      window?.log?.warn('getAllFromCache final attempt for envelope', item.id);
      await removeUnprocessed(item.id);
    } else {
      await updateUnprocessedAttempts(item.id, attempts);
    }
  } catch (error) {
    window?.log?.error(
      'getAllFromCache error updating item after load:',
      error && error.stack ? error.stack : error
    );
  }

  return item;
}

export async function getAllFromCache() {
  window?.log?.info('getAllFromCache');
  const items = await fetchAllFromCache();

  window?.log?.info('getAllFromCache loaded', items.length, 'saved envelopes');

  return Promise.all(_.map(items, bumpAttemptsOrRemove));
}

export async function getAllFromCacheForSource(source: string) {
  const items = await fetchAllFromCache();

  const itemsFromSource = items.filter(item => getCachedEnvelopeSource(item) === source);

  window?.log?.info('getAllFromCacheForSource loaded', itemsFromSource.length, 'saved envelopes');

  return Promise.all(_.map(itemsFromSource, bumpAttemptsOrRemove));
}

/**
 * The source of a cached envelope: the group for a closed group message (its senderIdentity is
 * the member who sent it). `source` is only saved once the message is decrypted, so read it from
 * the envelope otherwise. Undefined if the envelope can't be read.
 */
function getCachedEnvelopeSource(item: any): string | undefined {
  if (item.source) {
    return item.source;
  }
  try {
    const envelopeArray = new Uint8Array(StringUtils.encode(item.envelope, 'base64'));
    return SignalService.Envelope.decode(envelopeArray).source || undefined;
  } catch (e) {
    return undefined;
  }
}

export async function updateCache(envelope: EnvelopePlus, plaintext: ArrayBuffer): Promise<void> {
  const { id } = envelope;
  const item = await getUnprocessedById(id);
  if (!item) {
    window?.log?.error(`updateCache: Didn't find item ${id} in cache to update`);
    return;
  }

  item.source = envelope.source;

  // For medium-size closed groups
  if (envelope.senderIdentity) {
    item.senderIdentity = envelope.senderIdentity;
  }

  item.decrypted = StringUtils.decode(plaintext, 'base64');

  return updateUnprocessedWithData(item.id, item);
}
