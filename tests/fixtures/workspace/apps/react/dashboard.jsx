import React from 'react'
import {createRoot} from 'react-dom/client'

function Metric({item}) {
  return <article className="rounded-md bg-blue-50 p-6">{item}</article>
}
function Dashboard() {
  const [period, setPeriod] = React.useState('Weekly')
  return <section className="p-6">
    <h1 className="text-4xl font-bold">Performance</h1>
    <button onClick={() => setPeriod('Monthly')}>{period}</button>
    <div className="grid md:grid-cols-2 gap-4">
      {['New orders','Cancellations'].map(item => <Metric key={item} item={item} />)}
    </div>
  </section>
}
createRoot(document.querySelector('#app')).render(<Dashboard/>)
