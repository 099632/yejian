/** 官方模型能力：V4 Pro 不支持图片输入，Flash 支持。第三方模型未知，不在这里限制。 */
export const supportsImages = (model: string): boolean => !/^deepseek-v4-pro\b/i.test(model.trim())
