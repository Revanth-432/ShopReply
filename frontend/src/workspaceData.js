export const routes = {
  insights: 'top', dashboard: 'setup', preview: 'preview', knowledge: 'knowledge-base',
  knowledgeGaps: 'knowledge-gaps', catalogue: 'catalogue', widget: 'embed-widget',
  leads: 'leads', appointments: 'appointment-requests', conversation: 'leads',
}

export function pageFor(hash) {
  return Object.keys(routes).find(page => routes[page] === hash) || 'insights'
}

export const copyrightYear = new Date().getFullYear()

export const titles = {
  callback: 'New callback request',
  conversation: 'New Ask a person conversation',
  appointment: 'New appointment request',
}
