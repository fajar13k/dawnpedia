import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

/* A credit can be a plain name ("fajar13k") or a linked person
   ({ name: "Wira", url: "https://www.instagram.com/songfulseal34" }).
   Credit links accept an absolute http(s) URL or a site-relative path. */
const creditUrl = z
  .string()
  .refine((value) => {
    if (value.startsWith('/') && !value.startsWith('//')) return true;
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Credit link must be an http(s) URL or a site path starting with /');

const creditPerson = z.union([
  z.string().min(1),
  z.object({ name: z.string().min(1), url: creditUrl.optional() }),
]);

const galleries = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/galleries' }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    location: z.string().optional(),
    /* Gallery credits (top-level frontmatter keys).
       photographer + category are required; assistants/talents may be empty
       (solo shoots). The Credits Venue row reuses `location`. */
    photographer: creditPerson,
    assistants: z.array(creditPerson).default([]),
    talents: z.array(creditPerson).default([]),
    /* `location` doubles as the Venue credit — no separate venue field. */
    category: z.enum(['Private', 'Event', 'Passion']),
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
