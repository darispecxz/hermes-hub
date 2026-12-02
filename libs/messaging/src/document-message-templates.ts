import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Template = { body: string };
type TemplateCatalog = Record<string, Template>;

const templatePath = process.env.MESSAGE_TEMPLATES_PATH ?? join(process.cwd(), 'config', 'document-message-templates.json');

export function renderDocumentMessage(documentType: string, variables: Record<string, string> = {}): string {
  const catalog = JSON.parse(readFileSync(templatePath, 'utf8')) as TemplateCatalog;
  const template = catalog[documentType];
  if (!template?.body) throw new Error(`No message template configured for document type: ${documentType}`);
  return template.body.replace(/{{([a-zA-Z0-9_]+)}}/g, (_match, key: string) => {
    const value = variables[key];
    if (typeof value !== 'string' || !value.trim()) throw new Error(`Missing template variable: ${key}`);
    return value.trim();
  });
}
