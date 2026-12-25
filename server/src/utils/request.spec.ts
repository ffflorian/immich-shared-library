import { getAppVersionFromUA, isImoraClient, isSensitiveKey, redactUrl } from 'src/utils/request.js';

describe(getAppVersionFromUA.name, () => {
  it('should get the app version for android', () => {
    expect(getAppVersionFromUA('immich-android/1.123.4')).toEqual('1.123.4');
  });

  it('should get the app version for ios', () => {
    expect(getAppVersionFromUA('immich-ios/1.123.4')).toEqual('1.123.4');
  });

  it('should get the app version for unknown', () => {
    expect(getAppVersionFromUA('immich-unknown/1.123.4')).toEqual('1.123.4');
  });
});

describe(redactUrl.name, () => {
  it.each([
    ['/api/assets/1/video/playback?sessionKey=secret', '/api/assets/1/video/playback?sessionKey=********'],
    ['/api/assets/1/original?key=secret&edited=true', '/api/assets/1/original?key=********&edited=true'],
    [
      '/api/timeline/buckets?visibility=timeline&slug=secret',
      '/api/timeline/buckets?visibility=timeline&slug=********',
    ],
    ['/api/albums?apiKey=secret', '/api/albums?apiKey=********'],
    ['/api/oauth/mobile-redirect?code=secret&state=abc', '/api/oauth/mobile-redirect?code=********&state=abc'],
  ])('should redact %s', (url, expected) => {
    expect(redactUrl(url)).toEqual(expected);
  });

  it.each(['/api/albums', '/api/search/suggestions?type=country&monkey=1', '/api/assets?key'])(
    'should not change %s',
    (url) => {
      expect(redactUrl(url)).toEqual(url);
    },
  );
});

describe(isImoraClient.name, () => {
  it.each(['Imora/1 CFNetwork/3860.100.1 Darwin/25.0.0', 'ImoraShare/12 CFNetwork/3860.100.1', 'imora-ios/1.2.3'])(
    'should match %s',
    (userAgent) => {
      expect(isImoraClient({ 'user-agent': userAgent })).toBe(true);
    },
  );

  it.each([
    undefined,
    'immich-ios/4.0.1',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Safari/604.1',
  ])('should not match %s', (userAgent) => {
    expect(isImoraClient({ 'user-agent': userAgent })).toBe(false);
  });
});

describe(isSensitiveKey.name, () => {
  it.each([
    'password',
    'newPassword',
    'pinCode',
    'newPinCode',
    'token',
    'logout_token',
    'clientSecret',
    'codeVerifier',
  ])('should match %s', (key) => {
    expect(isSensitiveKey(key)).toBe(true);
  });

  it.each(['key', 'name', 'email', 'assetIds'])('should not match %s', (key) => {
    expect(isSensitiveKey(key)).toBe(false);
  });
});
