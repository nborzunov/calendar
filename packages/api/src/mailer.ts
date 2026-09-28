export type Mailer = {
  sendSignInCode(email: string, code: string): Promise<void>;
};

export type SentCode = {
  email: string;
  code: string;
};

export type MemoryMailer = Mailer & {
  messages: SentCode[];
  latestCode(email: string): string | undefined;
};

export function memoryMailer(): MemoryMailer {
  const messages: SentCode[] = [];
  return {
    messages,
    latestCode(email) {
      const normalized = email.trim().toLowerCase();
      for (let index = messages.length - 1; index >= 0; index -= 1) {
        if (messages[index]?.email === normalized) return messages[index]?.code;
      }
      return undefined;
    },
    async sendSignInCode(email, code) {
      messages.push({ email, code });
    },
  };
}

export function consoleMailer(): Mailer {
  return {
    async sendSignInCode(email, code) {
      console.log(`Sign-in code for ${email}: ${code}`);
    },
  };
}

export function resendMailer(apiKey: string, from: string): Mailer {
  return {
    async sendSignInCode(email, code) {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [email],
          subject: 'Your sign-in code',
          text: `Your sign-in code is ${code}. It expires in ten minutes.`,
        }),
      });
      if (!response.ok) {
        throw new Error(`Could not send the sign-in email (${response.status}).`);
      }
    },
  };
}
