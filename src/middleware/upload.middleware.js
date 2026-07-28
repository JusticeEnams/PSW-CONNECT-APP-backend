import multer from 'multer';

const acceptedTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 5 },
  fileFilter: (req, file, callback) => {
    if (!acceptedTypes.has(file.mimetype)) {
      const error = new Error('Only JPG, PNG, WebP, and GIF images are allowed');
      error.status = 400;
      return callback(error);
    }
    callback(null, true);
  },
});

export const uploadPostImages = imageUpload.array('images', 5);
export const uploadProfileImage = imageUpload.single('image');

const documentTypes = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);
const documentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 2 },
  fileFilter: (req, file, callback) => {
    if (!documentTypes.has(file.mimetype)) {
      const error = new Error('Resume and cover letter must be PDF, DOC, or DOCX files');
      error.status = 400;
      return callback(error);
    }
    callback(null, true);
  },
});
export const uploadApplicationDocuments = documentUpload.fields([
  { name: 'resume', maxCount: 1 },
  { name: 'coverLetter', maxCount: 1 },
]);
export const uploadResumeForParsing = documentUpload.single('resume');
