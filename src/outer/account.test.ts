import assert from 'node:assert/strict';
import { test } from 'node:test';
import { outerCollectionFolder, outerProfileAvatar, updateOuterProfile } from './api.ts';

const profile = {
  id: 'example-account', display_name: 'Rin', username: 'rin', bio: 'Old bio',
  avatar: { custom: '/assets/portrait.png' }, cover_url: '/assets/cover.png',
  website: 'https://example.org', location: 'Shanghai', about_html: '<p>About me</p>',
};

test('uses the outer profile portrait, including older inline raster avatars', () => {
  assert.equal(outerProfileAvatar(profile), 'https://rinspace.com/assets/portrait.png');
  const inline = 'data:image/png;base64,AAAA';
  assert.equal(outerProfileAvatar({ ...profile, avatar: { custom: inline } }), inline);
  assert.equal(outerProfileAvatar({ ...profile, avatar: { custom: 'http://example.org/photo.png', gravatar: 'https://example.org/backup.png' } }),
    'https://example.org/backup.png');
  assert.equal(outerProfileAvatar({ ...profile, avatar: { custom: 'data:image/svg+xml;base64,AAAA' } }), undefined);
});

test('profile changes preserve the other editable fields in the existing PUT contract', async context => {
  context.mock.method(globalThis, 'fetch', async (input: string, options: RequestInit) => {
    assert.equal(input, 'https://rinspace.com/api/user/info');
    assert.equal(options.method, 'PUT');
    assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer fixture');
    assert.equal(options.credentials, 'omit');
    assert.deepEqual(JSON.parse(String(options.body)), {
      display_name: 'Rin', avatar: profile.avatar, cover_url: profile.cover_url, bio: '',
      website: profile.website, location: profile.location, about_html: profile.about_html,
    });
    return Response.json({ ...profile, bio: '' });
  });
  const updated = await updateOuterProfile('fixture', new AbortController().signal, profile, { bio: '' });
  assert.equal(updated.bio, '');
});

test('opens a collection folder with the current account token and no public profile query', async context => {
  const result = { children: [{ id: '4', name: 'Books' }], items: [] };
  context.mock.method(globalThis, 'fetch', async (input: string, options: RequestInit) => {
    assert.equal(input, 'https://rinspace.com/api/collection/folders?folderId=12');
    assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer fixture');
    assert.equal(options.credentials, 'omit');
    return Response.json(result);
  });
  assert.deepEqual(await outerCollectionFolder('fixture', new AbortController().signal, '12'), result);
});
