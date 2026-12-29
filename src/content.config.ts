import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const galleries = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/galleries' }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    location: z.string().optional(),
    coverImage: z.url(),
    photos: z.array(
      z.object({
        url: z.url(),
        alt: z.string().default(''),
        caption: z.string().optional(),
        /* Optional intrinsic dimensions: lets the detail-page showcase reserve each
           photo's natural aspect ratio before it loads (no cropping, no layout shift). */
        width: z.number().int().positive().optional(),
        height: z.number().int().positive().optional(),
      }),
    ),
  }),
});

export const collections = { galleries };
