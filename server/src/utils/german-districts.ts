import { Insertable } from 'kysely';
import { GeodataPlacesTable } from 'src/schema/tables/geodata-places.table.js';

type GeodataPlace = Insertable<GeodataPlacesTable>;
type City = { place: GeodataPlace; population: number };
type District = { id: number; latitude: number; longitude: number; municipalityCode: string };

export class GermanDistricts {
  private cities = new Map<string, City>();
  private districts: District[] = [];

  addDistrict(fields: string[]) {
    const municipalityCode = this.getMunicipalityCode(fields);
    if (!municipalityCode || fields[7] !== 'PPLX') {
      return;
    }

    this.districts.push({
      id: Number.parseInt(fields[0]),
      latitude: Number(fields[4]),
      longitude: Number(fields[5]),
      municipalityCode,
    });
  }

  addPlace(fields: string[], place: GeodataPlace) {
    const municipalityCode = this.getMunicipalityCode(fields);
    if (!municipalityCode) {
      return;
    }

    const population = Number(fields[14]);
    const city = this.cities.get(municipalityCode);
    if (!city || population > city.population) {
      this.cities.set(municipalityCode, { place, population });
    }
  }

  toGeodataPlaces() {
    const places: GeodataPlace[] = [];
    for (const { id, latitude, longitude, municipalityCode } of this.districts) {
      const city = this.cities.get(municipalityCode);
      if (city) {
        places.push({ ...city.place, id: -id, latitude, longitude });
      }
    }
    return places;
  }

  private getMunicipalityCode(fields: string[]) {
    return fields[8] === 'DE' ? fields[13] : undefined;
  }
}
