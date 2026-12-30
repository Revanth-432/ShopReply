import { Icon } from './Interface.jsx'
import { Sculpture } from './Brand.jsx'
import './Landing.css'

import { plans } from './planData.js'

export function Plans({ choose }) {
  return <>
    <p className="plan-note">Proposed plans · Example monthly pricing and features. No billing or usage limits are applied here.</p>
    <div className="plans">
      {plans.map(plan => <article className="panel" key={plan.name}>
        <Sculpture finish={plan === plans[0] ? 'ivory' : 'copper'}/><h3>{plan.name}</h3><p>{plan.caption}</p>
        <div className="price"><strong>{plan.price}</strong> / month</div>
        <ul>{plan.features.map(feature => <li key={feature}><Icon name="check"/>{feature}</li>)}</ul>
        {plan === plans[0] ? choose ? <button className="save-button" onClick={choose}>Continue for free</button>
          : <a className="cta" href="#register">Get started <Icon name="chevron"/></a>
          : <span className="soon">Premium coming soon</span>}
      </article>)}
    </div>
  </>
}


