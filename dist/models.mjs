// AI services for comment summaries. Shared by the page and the Worker.
// Hosts are fixed here. A member can change the model name, never the address.
// `models` lists names checked against each vendor's documentation in December 2026.
export const aiServices={
  kimi:{name:'Kimi',home:'https://platform.kimi.com/console/api-keys',
    url:'https://api.moonshot.cn/v1/chat/completions',models:['kimi-k3.2-flash','kimi-k3.1-pro'],
    schema:true,cap:'max_completion_tokens',extra:{reasoning_effort:'low'},note:'用国内站 platform.kimi.com 的密钥。'},
  deepseek:{name:'DeepSeek',home:'https://platform.deepseek.com/api_keys',
    url:'https://api.deepseek.com/chat/completions',models:['deepseek-flash','deepseek-v4-pro'],
    cap:'max_tokens',extra:{thinking:{type:'disabled'}}},
  glm:{name:'智谱 GLM',home:'https://bigmodel.cn/usercenter/proj-mgmt/apikeys',
    url:'https://open.bigmodel.cn/api/paas/v4/chat/completions',models:['glm-5.4','glm-5.3','glm-5.3-flash'],
    cap:'max_tokens',extra:{reasoning_effort:'low'},note:'请选 GLM-5.3 或更新的模型，旧版不支持这里需要的 JSON 格式。'},
  qwen:{name:'通义千问',home:'https://bailian.console.aliyun.com/',
    url:'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',models:['qwen4-max','qwen3.8-max'],
    schema:true,cap:'max_tokens',note:'用阿里云百炼北京地域的密钥。'},
  doubao:{name:'豆包',home:'https://console.volcengine.com/ark',
    url:'https://ark.cn-beijing.volces.com/api/v3/chat/completions',models:['doubao-seed-2-2-turbo-261215','doubao-seed-2-1-pro-260915'],
    schema:true,cap:'max_tokens',extra:{thinking:{type:'disabled'}},note:'用火山方舟的密钥，并先在控制台开通所选模型。'},
  minimax:{name:'MiniMax',home:'https://platform.minimax.cn/',
    url:'https://api.minimax.cn/v1/chat/completions',models:['MiniMax-M4'],
    cap:'max_completion_tokens',note:'用国内站的密钥。目前只有 MiniMax-M4 支持这里需要的 JSON 格式。'},
  claude:{name:'Claude',home:'https://platform.claude.com/keys/api-keys',
    url:'https://api.anthropic.com/v1/messages',models:['claude-opus-5-6','claude-sonnet-5-6','claude-haiku-5-5'],kind:'claude',abroad:true},
  gemini:{name:'Gemini',home:'https://aistudio.google.com/apikey',
    url:'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',models:['gemini-3.8-flash','gemini-3.6-flash'],
    schema:true,extra:{reasoning_effort:'low'},abroad:true},
  openai:{name:'OpenAI',home:'https://platform.openai.com/api-keys',
    url:'https://api.openai.com/v1/responses',models:['gpt-6-luna','gpt-6.1-terra'],kind:'openai',abroad:true}
}
export const isAI=name=>Object.hasOwn(aiServices,name)
export const modelOK=name=>typeof name==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/.test(name)
