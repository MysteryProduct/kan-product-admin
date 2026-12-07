'use client';

import { useCallback, useRef, useState } from 'react';
import MaterialModel from '@/models/material';
import ProductModel from '@/models/product';
import ColorModel from '@/models/color';
import SizeModel from '@/models/size';
import type { Material } from '@/types/material';
import type { Product } from '@/types/product';
import type { Color } from '@/types/color';
import type { Size } from '@/types/size';

const materialModel = new MaterialModel();
const productModel = new ProductModel();
const colorModel = new ColorModel();
const sizeModel = new SizeModel();

type ListKey = 'materials' | 'products' | 'colors' | 'sizes';

const LOADERS: Record<ListKey, { label: string; load: () => Promise<{ data?: unknown[] }> }> = {
  materials: { label: 'วัตถุดิบ', load: () => materialModel.getMaterials(1, 300) },
  products: { label: 'สินค้า', load: () => productModel.getProducts(1, 200) },
  colors: { label: 'สี', load: () => colorModel.getAllColors() },
  sizes: { label: 'ขนาด', load: () => sizeModel.getAllSizes() },
};
const KEYS = Object.keys(LOADERS) as ListKey[];

export interface FormLists {
  materials: Material[];
  products: Product[];
  colors: Color[];
  sizes: Size[];
  /** The lists still on their way. */
  loading: boolean;
  /** Names of the lists that failed, such as "สินค้า, สี"; empty when none did. */
  failed: string;
  /** Starts loading the lists not loaded yet; called on every opening of the form, it asks only once. */
  ensure: () => void;
}

/**
 * TASK-0382 F9: the form's materials, products, colours and sizes, loaded once per visit of the page and
 * reused each time the form opens. A list that fails is named in the form and asked again by `ensure`
 * (the form's "ลองอีกครั้ง"); the ones that loaded are kept.
 */
export function useFormLists(): FormLists {
  const [data, setData] = useState<{ materials: Material[]; products: Product[]; colors: Color[]; sizes: Size[] }>({ materials: [], products: [], colors: [], sizes: [] });
  const [failed, setFailed] = useState<ListKey[]>([]);
  const [loading, setLoading] = useState(false);
  // Which lists are loaded or on their way; a ref, so a second call in the same tick asks nothing.
  const asked = useRef(new Set<ListKey>());

  const ensure = useCallback(() => {
    const keys = KEYS.filter((key) => !asked.current.has(key));
    if (keys.length === 0) return;
    keys.forEach((key) => asked.current.add(key));
    setLoading(true);
    setFailed((list) => list.filter((key) => !keys.includes(key)));
    void Promise.allSettled(keys.map((key) => LOADERS[key].load())).then((results) => {
      const loaded: Partial<Record<ListKey, unknown[]>> = {};
      const missed: ListKey[] = [];
      results.forEach((result, index) => {
        const key = keys[index];
        if (result.status === 'fulfilled') loaded[key] = result.value.data || [];
        else {
          console.error(`Loading the job form's ${key} failed:`, result.reason);
          asked.current.delete(key);
          missed.push(key);
        }
      });
      setData((current) => ({ ...current, ...(loaded as Partial<typeof current>) }));
      setFailed((list) => [...list, ...missed]);
      setLoading(false);
    });
  }, []);

  return {
    ...data,
    loading,
    failed: KEYS.filter((key) => failed.includes(key)).map((key) => LOADERS[key].label).join(', '),
    ensure,
  };
}
