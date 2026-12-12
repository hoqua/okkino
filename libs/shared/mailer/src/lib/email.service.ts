import { createTransport, Transporter } from 'nodemailer'
import { render } from '@react-email/render'

import type { SendMailOptions } from 'nodemailer'
import OrderPlaced from './emails/order-placed'
import { DispatchOrderArgs, OrderNotificationArgs, SendOrderArgs } from './types'
import OrderDispatched from './emails/order-dispatched'
import OrderCanceled from './emails/order-cancelled'
import OrderNotificationTemplate from './emails/order-notification'

const defaultEmailOptions = {
  from: {
    name: 'OK KINO',
    address: 'contact@studiookkino.com'
  },
  sender: {
    name: 'OK KINO',
    address: 'contact@studiookkino.com'
  }
}

let transporter: Transporter
export const getTransporter = async (pass: string) => {
  if (!transporter && process.env['EMAIL_TRANSPORT'] === 'json') {
    // Local/e2e stub: no SMTP connection, nodemailer serialises the message to JSON and logs it.
    const jsonTransporter: Transporter = createTransport({ jsonTransport: true })
    const sendMail = jsonTransporter.sendMail.bind(jsonTransporter)
    // jsonTransport only returns the serialised message in `info.message`; log it so local runs
    // and e2e can see which emails would have gone out (recipient, subject).
    jsonTransporter.sendMail = (async (options: SendMailOptions) => {
      // lets e2e simulate "mailer down" for one recipient without touching SMTP
      if (String(options.to).endsWith('@fail.e2e')) throw new Error('[mailer] simulated failure')
      const info = await sendMail(options)
      console.log(
        '[mailer] json email',
        JSON.stringify({ to: options.to, subject: options.subject })
      )
      return info
    }) as Transporter['sendMail']
    transporter = jsonTransporter
    console.log('[mailer] EMAIL_TRANSPORT=json: using nodemailer jsonTransport, no email is sent')
  }

  if (!transporter) {
    transporter = createTransport({
      host: 'mail.privateemail.com',
      port: 465,
      secure: true,
      auth: {
        user: 'contact@studiookkino.com',
        pass
      }
    })

    await new Promise((resolve, reject) => {
      // verify connection configuration
      transporter.verify(function (error, success) {
        if (error) {
          console.log(error)
          reject(error)
        } else {
          console.log('Server is ready to take our messages')
          resolve(success)
        }
      })
    })
  }

  return transporter
}

export async function sendOrderPlacedEmail(args: SendOrderArgs) {
  const { email, pass } = args

  const options: SendMailOptions = {
    ...defaultEmailOptions,
    to: email,
    subject: 'Thank you for your purchase.',
    html: await render(OrderPlaced(args))
  }

  const mailer = await getTransporter(pass)
  await mailer.sendMail(options)
}

export async function sendDispatchedOrderEmail(args: DispatchOrderArgs) {
  const { email, pass } = args.order
  const options: SendMailOptions = {
    ...defaultEmailOptions,
    to: email,
    subject: 'Your order has been dispatched',
    html: await render(OrderDispatched(args))
  }

  const mailer = await getTransporter(pass)
  await mailer.sendMail(options)
}

export async function sendCancelOrderEmail(args: SendOrderArgs) {
  const { email, pass } = args
  const options: SendMailOptions = {
    ...defaultEmailOptions,
    to: email,
    subject: 'Your order has been canceled',
    html: await render(OrderCanceled(args))
  }

  const mailer = await getTransporter(pass)
  await mailer.sendMail(options)
}

export async function sendEmailOrderNotification(args: OrderNotificationArgs) {
  const options: SendMailOptions = {
    ...defaultEmailOptions,
    to: 'contact@studiookkino.com',
    subject: `New OKKINO Order Placed - Order #${args.orderId}`,
    html: await render(OrderNotificationTemplate(args))
  }

  const mailer = await getTransporter(args.pass)
  await mailer.sendMail(options)
}
