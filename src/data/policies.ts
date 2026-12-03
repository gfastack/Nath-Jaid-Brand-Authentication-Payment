// Policy pages, loaded from brand/policies/ (the only place policy text lives).
import type { MarkdownInstance } from 'astro';

export interface PolicyFrontmatter {
  title: string;
  description: string;
  status: 'draft' | 'approved';
  updated: string;
}

export interface Policy {
  slug: string;
  title: string;
  description: string;
  status: PolicyFrontmatter['status'];
  updated: string;
  Content: MarkdownInstance<PolicyFrontmatter>['Content'];
}

const files = import.meta.glob<MarkdownInstance<PolicyFrontmatter>>('../../brand/policies/*.md', { eager: true });

/** Footer and checkout order. */
const ORDER = ['shipping', 'returns', 'privacy', 'terms'];

export const policies: Policy[] = Object.entries(files)
  .map(([path, file]) => ({
    slug: path.split('/').pop()!.replace(/\.md$/, ''),
    title: file.frontmatter.title,
    description: file.frontmatter.description,
    status: file.frontmatter.status,
    updated: String(file.frontmatter.updated),
    Content: file.Content,
  }))
  .sort((a, b) => ORDER.indexOf(a.slug) - ORDER.indexOf(b.slug));
