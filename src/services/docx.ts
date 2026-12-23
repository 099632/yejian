import { strToU8, zipSync } from 'fflate'

/**
 * 极简 DOCX 读写：只覆盖「模板导出 → 用户在 Word 里写 → 再导回来」这条链路。
 *
 * 段落只分「正文 / 标题 1–3」，用 Word 内置的 Heading1–3 样式，Word/WPS 打开即可看到层级；
 * 读取 .docx 的逻辑在 settingDocs.ts（extractDocxText），与 TXT/MD 共用同一条导入链路。
 */

export type DocxBlock = {
  text: string
  /** 1–3 表示 Word 的「标题 1/2/3」，缺省是正文 */
  heading?: 1 | 2 | 3
}

const MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`

const PACKAGE_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`

const DOCUMENT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`

const styleBlock = (id: string, name: string, size: number, bold: boolean) => {
  const runProps = `<w:rPr>${bold ? '<w:b/>' : ''}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr>`
  return `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr>${runProps}</w:style>`
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="宋体"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
${styleBlock('Heading1', 'heading 1', 32, true)}
${styleBlock('Heading2', 'heading 2', 26, true)}
${styleBlock('Heading3', 'heading 3', 24, true)}
</w:styles>`

const escapeXml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')

const paragraph = ({ text, heading }: DocxBlock) => {
  const props = heading ? `<w:pPr><w:pStyle w:val="Heading${heading}"/></w:pPr>` : ''
  // 空段落保留成空行，Word 里的排版和导出前的模板一致
  if (!text.trim()) {
    return '<w:p/>'
  }
  const run = `<w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`
  return `<w:p>${props}${run}</w:p>`
}

const documentXml = (blocks: DocxBlock[]) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
${blocks.map(paragraph).join('\n')}
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>
</w:body></w:document>`

/** 生成 .docx（Word 2007+ 格式；只含正文与标题样式，无图片/表格） */
export const buildDocx = (blocks: DocxBlock[]): Blob => {
  const zipped = zipSync(
    {
      '[Content_Types].xml': strToU8(CONTENT_TYPES),
      '_rels/.rels': strToU8(PACKAGE_RELS),
      'word/document.xml': strToU8(documentXml(blocks)),
      'word/styles.xml': strToU8(STYLES),
      'word/_rels/document.xml.rels': strToU8(DOCUMENT_RELS),
    },
    { level: 6 }
  )
  return new Blob([zipped.slice()], { type: MIME })
}
