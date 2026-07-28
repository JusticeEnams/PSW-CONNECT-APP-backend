export function notFound(req, res) {
  res.status(404).json({ message: `Route ${req.method} ${req.originalUrl} not found` });
}

export function errorHandler(error, req, res, next) {
  if (error.name === 'ZodError') {
    return res.status(400).json({ message: 'Please check the submitted information', errors: error.issues });
  }
  if (error.code === 'LIMIT_FILE_SIZE') {
    const document = ['resume', 'coverLetter'].includes(error.field);
    return res.status(413).json({ message: document ? 'Documents must be 8 MB or smaller' : 'Images must be 5 MB or smaller' });
  }
  if (error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE') {
    const document = ['resume', 'coverLetter'].includes(error.field);
    return res.status(400).json({ message: document ? 'Attach one resume and one cover letter at most' : 'Choose no more than 5 pictures' });
  }
  if (error.name === 'MulterError') return res.status(400).json({ message: error.message });
  if (!error.status || error.status >= 500) console.error(error);
  res.status(error.status || 500).json({ message: error.message || 'Internal server error' });
}
