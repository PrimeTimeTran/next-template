// server/api/foo/index.get.ts

export async function GET() {
  return new Response(
    JSON.stringify({
      wizards: ['Harry', 'Ron', 'Hermione'],
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
      },
    },
  )
}
