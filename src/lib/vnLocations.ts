/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect } from 'react';
import { Provinces, Districts } from 'vietnam-divisions-js';
import { LocationItem, PROVINCES as LEGACY_PROVINCES, DISTRICTS as LEGACY_DISTRICTS, WARDS as LEGACY_WARDS } from '../data.ts';

const LEGACY_PROVINCE_TO_V2: Record<string, string> = {
  HP: '31',
  HN: '01',
  QN: '22',
  HD: '30',
  TB: '34',
  ND: '36',
  HY: '33',
  BN: '27',
  TN: '19',
  SG: '79',
  DN: '48',
};

const OTHER_PROVINCE_ITEM: LocationItem = { code: 'OTHER', name: 'Tỉnh/Thành phố khác...' };
const OTHER_DISTRICT_ITEM: LocationItem = { code: 'OTHER_DIST', name: 'Quận/Huyện khác...' };
const OTHER_WARD_ITEM: LocationItem = { code: 'OTHER_WARD', name: 'Phường/Xã khác...' };

let cachedProvinces: LocationItem[] | null = null;
const cachedDistricts = new Map<string, LocationItem[]>();
const cachedWards = new Map<string, LocationItem[]>();

export function normalizeLegacyProvinceCode(code?: string): string {
  if (!code) return '';
  return LEGACY_PROVINCE_TO_V2[code] || code;
}

export function getLegacyProvinceName(code?: string): string {
  if (!code) return '';
  return LEGACY_PROVINCES.find((p) => p.code === code)?.name || '';
}

export function getLegacyDistrictName(provinceCode: string, districtCode: string): string {
  const fromDirect = LEGACY_DISTRICTS[provinceCode]?.find((d) => d.code === districtCode)?.name;
  if (fromDirect) return fromDirect;
  for (const list of Object.values(LEGACY_DISTRICTS)) {
    const found = list.find((d) => d.code === districtCode);
    if (found) return found.name;
  }
  return '';
}

export function getLegacyWardName(districtCode: string, wardCode: string): string {
  const fromDirect = LEGACY_WARDS[districtCode]?.find((w) => w.code === wardCode)?.name;
  if (fromDirect) return fromDirect;
  for (const list of Object.values(LEGACY_WARDS)) {
    const found = list.find((w) => w.code === wardCode);
    if (found) return found.name;
  }
  return '';
}

export async function loadAllProvinces(): Promise<LocationItem[]> {
  if (cachedProvinces) return cachedProvinces;
  const list = await Provinces.getAllProvince();
  const mapped = list
    .map((p) => ({ code: p.idProvince, name: p.name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  cachedProvinces = [...mapped, OTHER_PROVINCE_ITEM];
  return cachedProvinces;
}

export async function loadDistrictsForProvince(rawProvinceCode: string): Promise<LocationItem[]> {
  if (!rawProvinceCode) return [];
  if (rawProvinceCode === 'OTHER') return [OTHER_DISTRICT_ITEM];
  const provinceCode = normalizeLegacyProvinceCode(rawProvinceCode);
  const cached = cachedDistricts.get(provinceCode);
  if (cached) return cached;
  try {
    const list = await Provinces.getDistrictsByProvinceId(provinceCode);
    const mapped = list
      .map((d) => ({ code: d.idDistrict, name: d.name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    const result = [...mapped, OTHER_DISTRICT_ITEM];
    cachedDistricts.set(provinceCode, result);
    return result;
  } catch {
    return [OTHER_DISTRICT_ITEM];
  }
}

export async function loadWardsForDistrict(rawDistrictCode: string): Promise<LocationItem[]> {
  if (!rawDistrictCode) return [];
  if (rawDistrictCode === 'OTHER_DIST') return [OTHER_WARD_ITEM];
  const cached = cachedWards.get(rawDistrictCode);
  if (cached) return cached;
  try {
    const list = await Districts.getCommunesByDistrictId(rawDistrictCode);
    const mapped = list
      .map((w) => ({ code: w.idCommune, name: w.name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    const result = [...mapped, OTHER_WARD_ITEM];
    cachedWards.set(rawDistrictCode, result);
    return result;
  } catch {
    return [OTHER_WARD_ITEM];
  }
}

export function resolveDistrictCodeInList(
  rawProvinceCode: string,
  rawDistrictCode: string,
  districts: LocationItem[]
): { code: string; custom: string } {
  if (!rawDistrictCode) return { code: '', custom: '' };
  if (rawDistrictCode === 'OTHER_DIST') return { code: 'OTHER_DIST', custom: '' };
  if (districts.some((d) => d.code === rawDistrictCode)) {
    return { code: rawDistrictCode, custom: '' };
  }
  const legacyName = getLegacyDistrictName(rawProvinceCode, rawDistrictCode);
  if (legacyName) {
    const matched = districts.find(
      (d) => d.name.toLowerCase() === legacyName.toLowerCase()
    );
    if (matched) return { code: matched.code, custom: '' };
    return { code: 'OTHER_DIST', custom: legacyName };
  }
  return { code: 'OTHER_DIST', custom: rawDistrictCode };
}

export function resolveWardCodeInList(
  rawDistrictCode: string,
  rawWardCode: string,
  wards: LocationItem[]
): { code: string; custom: string } {
  if (!rawWardCode) return { code: '', custom: '' };
  if (rawWardCode === 'OTHER_WARD') return { code: 'OTHER_WARD', custom: '' };
  if (wards.some((w) => w.code === rawWardCode)) {
    return { code: rawWardCode, custom: '' };
  }
  const legacyName = getLegacyWardName(rawDistrictCode, rawWardCode);
  if (legacyName) {
    const matched = wards.find(
      (w) => w.name.toLowerCase() === legacyName.toLowerCase()
    );
    if (matched) return { code: matched.code, custom: '' };
    return { code: 'OTHER_WARD', custom: legacyName };
  }
  return { code: 'OTHER_WARD', custom: rawWardCode };
}

export function useVnLocations(provinceCode: string, districtCode: string) {
  const [provinces, setProvinces] = useState<LocationItem[]>(cachedProvinces || []);
  const [districts, setDistricts] = useState<LocationItem[]>([]);
  const [wards, setWards] = useState<LocationItem[]>([]);

  useEffect(() => {
    let active = true;
    loadAllProvinces().then((list) => {
      if (active) setProvinces(list);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!provinceCode) {
      setDistricts([]);
      return;
    }
    loadDistrictsForProvince(provinceCode).then((list) => {
      if (active) setDistricts(list);
    });
    return () => {
      active = false;
    };
  }, [provinceCode]);

  useEffect(() => {
    let active = true;
    if (!districtCode) {
      setWards([]);
      return;
    }
    loadWardsForDistrict(districtCode).then((list) => {
      if (active) setWards(list);
    });
    return () => {
      active = false;
    };
  }, [districtCode]);

  return { provinces, districts, wards };
}
