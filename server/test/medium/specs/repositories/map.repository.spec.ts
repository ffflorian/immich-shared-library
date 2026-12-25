import { Kysely } from 'kysely';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SystemMetadataKey } from 'src/enum.js';
import { ConfigRepository } from 'src/repositories/config.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { MapRepository } from 'src/repositories/map.repository.js';
import { SearchRepository } from 'src/repositories/search.repository.js';
import { SystemMetadataRepository } from 'src/repositories/system-metadata.repository.js';
import { DB } from 'src/schema/index.js';
import { automock, getKyselyDB } from 'test/utils.js';

type Place = {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  featureCode: string;
  state: string;
  municipalityCode: string;
  population: number;
  countryCode?: string;
};

const places: Place[] = [
  {
    id: 2_950_159,
    name: 'Berlin',
    latitude: 52.52437,
    longitude: 13.41053,
    featureCode: 'PPLC',
    state: '16',
    municipalityCode: '11000000',
    population: 3_426_354,
  },
  {
    id: 1001,
    name: 'Spandau',
    latitude: 52.5511,
    longitude: 13.19921,
    featureCode: 'PPLX',
    state: '16',
    municipalityCode: '11000000',
    population: 34_000,
  },
  {
    id: 1002,
    name: 'Falkensee',
    latitude: 52.55867,
    longitude: 13.0927,
    featureCode: 'PPL',
    state: '11',
    municipalityCode: '12063080',
    population: 39_000,
  },
  {
    id: 1003,
    name: 'Köln',
    latitude: 50.93333,
    longitude: 6.95,
    featureCode: 'PPLA2',
    state: '07',
    municipalityCode: '05315000',
    population: 963_395,
  },
  {
    id: 1004,
    name: 'Porz am Rhein',
    latitude: 50.88637,
    longitude: 7.0583,
    featureCode: 'PPL',
    state: '07',
    municipalityCode: '05315000',
    population: 14_000,
  },
  {
    id: 1005,
    name: 'Ostheim',
    latitude: 50.93143,
    longitude: 7.04224,
    featureCode: 'PPLX',
    state: '07',
    municipalityCode: '05315000',
    population: 10_000,
  },
  {
    id: 1006,
    name: 'Orphan District',
    latitude: 54,
    longitude: 10,
    featureCode: 'PPLX',
    state: '10',
    municipalityCode: '01000000',
    population: 1000,
  },
  {
    id: 1007,
    name: 'Paris',
    latitude: 48.85341,
    longitude: 2.3488,
    featureCode: 'PPLC',
    state: '11',
    municipalityCode: '75056',
    population: 2_138_551,
    countryCode: 'FR',
  },
  {
    id: 1008,
    name: 'Belleville',
    latitude: 48.8716,
    longitude: 2.3853,
    featureCode: 'PPLX',
    state: '11',
    municipalityCode: '75056',
    population: 10_000,
    countryCode: 'FR',
  },
];

const toLine = (place: Place) =>
  [
    place.id,
    place.name,
    place.name,
    '',
    place.latitude,
    place.longitude,
    'P',
    place.featureCode,
    place.countryCode ?? 'DE',
    '',
    place.state,
    '00',
    '',
    place.municipalityCode,
    place.population,
    '',
    '',
    'Europe/Berlin',
    '2026-01-01',
  ].join('\t');

describe(MapRepository.name, () => {
  let db: Kysely<DB>;
  let directory: string;
  let systemMetadata: SystemMetadataRepository;
  let sut: MapRepository;

  beforeAll(async () => {
    db = await getKyselyDB();
    directory = await mkdtemp(join(tmpdir(), 'geodata-'));

    const geodata = {
      dateFile: join(directory, 'geodata-date.txt'),
      admin1: join(directory, 'admin1.txt'),
      admin2: join(directory, 'admin2.txt'),
      cities500: join(directory, 'cities500.txt'),
      countryInfo: join(directory, 'countryInfo.txt'),
      naturalEarthCountriesPath: join(directory, 'countries.geojson'),
    };
    const square = [
      [0, 0],
      [0, 1],
      [1, 1],
      [0, 0],
    ];
    const countries = {
      type: 'FeatureCollection',
      features: [
        {
          properties: { ADMIN: 'Nowhere', ADM0_A3: 'XXX', TYPE: 'Country' },
          geometry: { type: 'Polygon', coordinates: [square] },
        },
      ],
    };
    await Promise.all([
      writeFile(geodata.dateFile, '2026-01-01\n'),
      writeFile(geodata.admin1, 'DE.16\tState of Berlin\nDE.11\tBrandenburg\nDE.07\tNorth Rhine-Westphalia'),
      writeFile(geodata.admin2, ''),
      writeFile(geodata.cities500, places.map((place) => toLine(place)).join('\n')),
      writeFile(geodata.countryInfo, 'DE\tDEU\t276\tGM\tGermany\nFR\tFRA\t250\tFR\tFrance'),
      writeFile(geodata.naturalEarthCountriesPath, JSON.stringify(countries)),
    ]);

    const config = new ConfigRepository();
    const env = config.getEnv();
    vi.spyOn(config, 'getEnv').mockReturnValue({ ...env, resourcePaths: { ...env.resourcePaths, geodata } });

    systemMetadata = new SystemMetadataRepository(db);
    await systemMetadata.set(SystemMetadataKey.ReverseGeocodingState, { lastUpdate: '2026-01-01\n' });
    sut = new MapRepository(
      config,
      systemMetadata,
      automock(LoggingRepository, { args: [undefined, { getEnv: () => ({}) }], strict: false }),
      db as never,
    );
    await sut.init();
  });

  afterAll(async () => {
    await rm(directory, { recursive: true, force: true });
    await db.destroy();
  });

  it('should import again when the database holds the upstream data of the same date', async () => {
    await expect(systemMetadata.get(SystemMetadataKey.ReverseGeocodingState)).resolves.toMatchObject({
      lastUpdate: '2026-01-01 (german-districts)',
    });
  });

  it.each([
    {
      test: 'use the city for a district close to a neighbouring town',
      point: { latitude: 52.545, longitude: 13.17 },
      expected: { city: 'Berlin', state: 'State of Berlin', country: 'Germany' },
    },
    {
      test: 'keep the neighbouring town',
      point: { latitude: 52.56, longitude: 13.1 },
      expected: { city: 'Falkensee', state: 'Brandenburg', country: 'Germany' },
    },
    {
      test: 'use the largest place of the municipality',
      point: { latitude: 50.93, longitude: 7.045 },
      expected: { city: 'Köln', state: 'North Rhine-Westphalia', country: 'Germany' },
    },
    {
      test: 'ignore districts outside of Germany',
      point: { latitude: 48.8716, longitude: 2.3853 },
      expected: { city: 'Paris', state: null, country: 'France' },
    },
    {
      test: 'ignore districts without a city',
      point: { latitude: 54, longitude: 10 },
      expected: { city: null, state: null, country: null },
    },
  ])('should $test', async ({ point, expected }) => {
    await expect(sut.reverseGeocode(point)).resolves.toEqual(expected);
  });

  it('should list a city only once in the place search', async () => {
    const results = await new SearchRepository(db).searchPlaces('Berlin');

    expect(results.filter(({ name }) => name === 'Berlin')).toEqual([expect.objectContaining({ id: 2_950_159 })]);
  });
});
